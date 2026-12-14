/* ============================================================================
   guidage.js — guidage pas à pas sur un trajet GraphHopper (api.lawatture.fr)

   Le trajet choisi (« Planifier » puis « Démarrer ») est figé en un tracé préparé :
   distance et temps cumulés en chaque point, consignes (virages) et étapes repérées
   par leur distance depuis le départ. Ensuite, tout est un calcul de position sur ce tracé :

     position (GPS ou simulation)
       → projection sur le tracé (fenêtre autour de la dernière position connue,
         pour ne pas sauter sur une autre portion quand le tracé repasse près de lui-même)
       → distance parcourue, écart au tracé, prochaine consigne, temps restant
       → annonces vocales (une seule fois chacune, plus tôt quand on roule vite)
       → hors du tracé quelques secondes ou à contresens : signalé (événement 'lost'), jamais de recalcul
         automatique ; l'interface propose de guider vers le tracé (restart). Recalcul complet seulement
         sur demande (reroute : étape ajoutée / retirée, options), avec le cap (headings).

   Entre deux positions (1 par seconde), la flèche avance le long du tracé à la vitesse
   mesurée : le mouvement reste fluide (display()).

   Aucune dépendance à la page : index.html fournit la carte et l'interface
   (session.onState / session.onEvent).
   ========================================================================== */
(function (global) {
  'use strict';
  global.LW2 = global.LW2 || {};
  const GH = 'https://api.lawatture.fr';
  const RAD = Math.PI / 180;

  /* ----------------------------- Géométrie ----------------------------- */
  // distance en mètres entre deux [lon, lat]
  const hav = (a, b) => {
    const s = Math.sin((b[1] - a[1]) * RAD / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin((b[0] - a[0]) * RAD / 2) ** 2;
    return 12742e3 * Math.asin(Math.sqrt(s));
  };
  // cap de a vers b, en degrés (0 = nord, sens horaire)
  const bearing = (a, b) => {
    const y = Math.sin((b[0] - a[0]) * RAD) * Math.cos(b[1] * RAD);
    const x = Math.cos(a[1] * RAD) * Math.sin(b[1] * RAD) - Math.sin(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.cos((b[0] - a[0]) * RAD);
    return (Math.atan2(y, x) / RAD + 360) % 360;
  };
  const angDiff = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
  const angLerp = (a, b, t) => { const d = ((b - a) % 360 + 540) % 360 - 180; return (a + d * t + 360) % 360; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ------------------------- Préparation du trajet ------------------------- */
  // indices (dans coords) des points demandés, dans l'ordre (même logique que splitIdx d'index.html)
  function waypointIdx(coords, wps) {
    const idx = [0];
    for (let j = 1; j < wps.length - 1; j++) {
      let k = idx[j - 1], best = Infinity;
      for (let i = idx[j - 1]; i < coords.length; i++) {
        const d = (coords[i][0] - wps[j][0]) ** 2 + (coords[i][1] - wps[j][1]) ** 2;
        if (d < best) { best = d; k = i; }
      }
      idx.push(k);
    }
    idx.push(coords.length - 1);
    return idx;
  }

  // path : tracé GraphHopper (points.coordinates, instructions, details, snapped_waypoints)
  // stops : lieux du trajet après le départ, dans l'ordre, chacun avec `wp` = indice de son point
  //         dans les points demandés (les points de passage, sans étape, n'y figurent pas)
  function prepare(path, stops) {
    const c = path.points.coordinates, n = c.length;
    const cum = new Float64Array(n), tcum = new Float64Array(n), brg = new Float32Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + hav(c[i - 1], c[i]);
    for (let i = 0; i < n - 1; i++) brg[i] = bearing(c[i], c[i + 1]);
    brg[n - 1] = brg[n - 2] || 0;
    // segments de moins de 1 m (points confondus) : cap du segment voisin, sinon cap 0 parasite
    for (let i = 1; i < n - 1; i++) if (cum[i + 1] - cum[i] < 1) brg[i] = brg[i - 1];
    for (let i = n - 3; i >= 0; i--) if (cum[i + 1] - cum[i] < 1) brg[i] = brg[i + 1];
    // temps : chaque consigne couvre un intervalle de points, sa durée est répartie selon les longueurs
    const ins = (path.instructions || []).map((x, k) => ({ k, sign: x.sign, text: x.text || '', street: x.street_name || '',
      ref: x.street_ref || '', exit: x.exit_number || 0, a: x.interval[0], b: x.interval[1], time: x.time / 1000, dist: x.distance }));
    if (ins.length) {
      for (const x of ins) {
        const L = cum[x.b] - cum[x.a] || 1;
        for (let i = x.a + 1; i <= x.b; i++) tcum[i] = tcum[x.a] + x.time * (cum[i] - cum[x.a]) / L;
      }
    } else for (let i = 1; i < n; i++) tcum[i] = (path.time / 1000) * cum[i] / (cum[n - 1] || 1);
    // numéro de route (street_ref) au début de chaque consigne, s'il manque dans la consigne
    for (const [a, b, ref] of path.details?.street_ref || []) for (const x of ins) if (!x.ref && ref && x.a >= a && x.a < b) x.ref = ref;
    for (const x of ins) { x.d = cum[x.a]; x.said = {}; }
    // angle réel de la manœuvre, mesuré sur le tracé (cap 30 m avant → cap 30 m après ; pour un rond-point :
    // cap d'entrée → cap de sortie). Positif = vers la droite. Sert au pictogramme et à la phrase.
    const R0 = { c, n, cum, tcum, brg, total: cum[n - 1] };
    const capAt = (d0, d1) => bearing(pointAt(R0, d0).ll, pointAt(R0, d1).ll);
    for (const x of ins) {
      const d = x.d, out = x.sign === 6 ? cum[x.b] : d;
      if (d < 1 || out >= cum[n - 1] - 1) { x.delta = 0; continue; }
      x.delta = ((capAt(out, out + 30) - capAt(Math.max(0, d - 30), d)) % 360 + 540) % 360 - 180;
    }
    for (const x of ins) x.kind = kindOf(x);
    // limitations de vitesse (si le serveur les donne : détail max_speed)
    const speed = (path.details?.max_speed || []).filter(([, , v]) => v > 0).map(([a, b, v]) => ({ d0: cum[a], d1: cum[b], v }));
    const wpi = waypointIdx(c, path.snapped_waypoints?.coordinates || [c[0], ...stops.map(s => [s.lon, s.lat])]);
    // ci : indice du point dans le tracé, donné directement (tracé recomposé avec des détours de recharge)
    const st = stops.map(s => { const i = s.ci != null ? Math.min(n - 1, s.ci) : wpi[s.wp] ?? n - 1; return { ...s, ci: i, d: cum[i], t: tcum[i] }; });
    return { c, n, cum, tcum, brg, ins, speed, stops: st, total: cum[n - 1], time: tcum[n - 1] };
  }

  // segment contenant la distance s (recherche dichotomique)
  function segAt(R, s) {
    let lo = 0, hi = R.n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (R.cum[m] <= s) lo = m; else hi = m; }
    return lo;
  }
  // point du tracé à la distance s : coordonnées, cap du segment, temps écoulé
  function pointAt(R, s) {
    s = clamp(s, 0, R.total);
    const i = segAt(R, s), j = Math.min(i + 1, R.n - 1), L = R.cum[j] - R.cum[i], t = L ? (s - R.cum[i]) / L : 0;
    const a = R.c[i], b = R.c[j];
    return { ll: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], brg: R.brg[i], t: R.tcum[i] + (R.tcum[j] - R.tcum[i]) * t, i };
  }

  // Cap de la flèche : celui du segment sous le curseur, sans regard devant (la flèche reste dans l'axe de la
  // route jusqu'au virage). À moins de r mètres d'un sommet, on passe en douceur au cap du segment voisin :
  // rotation continue, qui ne commence qu'au carrefour (reprise de LaWatture, roadbook.html).
  function roadHeading(R, s, r) {
    s = clamp(s, 0, R.total);
    const i = segAt(R, s), h = R.brg[i];
    let out = h;
    const dNext = R.cum[i + 1] - s, dPrev = s - R.cum[i];
    if (dNext < r && i + 1 < R.n - 1) out += (((R.brg[i + 1] - h) % 360 + 540) % 360 - 180) * .5 * (1 - dNext / r);
    if (dPrev < r && i > 0) out += (((R.brg[i - 1] - h) % 360 + 540) % 360 - 180) * .5 * (1 - dPrev / r);
    return (out % 360 + 360) % 360;
  }

  // projection d'une position sur le tracé, entre les distances s0 et s1 (tout le tracé par défaut).
  // hdg (cap de la voiture) : là où le tracé passe deux fois au même endroit en sens inverse (demi-tour au bout d'une
  // impasse, borne de recharge), la portion parcourue dans le sens de la marche l'emporte
  function project(R, p, s0 = 0, s1 = Infinity, hdg = null) {
    const K = Math.cos(p[1] * RAD), M = 111195;
    const i0 = segAt(R, Math.max(0, s0)), i1 = Math.min(R.n - 2, segAt(R, Math.min(R.total, s1)) + 1);
    let best = { off: Infinity, s: 0, i: 0 };
    for (let i = i0; i <= i1; i++) {
      const a = R.c[i], b = R.c[i + 1];
      const ax = (a[0] - p[0]) * K * M, ay = (a[1] - p[1]) * M, bx = (b[0] - p[0]) * K * M, by = (b[1] - p[1]) * M;
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      const t = L2 ? clamp(-(ax * dx + ay * dy) / L2, 0, 1) : 0;
      const off = Math.hypot(ax + dx * t, ay + dy * t), pen = hdg != null && angDiff(R.brg[i], hdg) > 100 ? 40 : 0;
      if (off + pen < (best.eff ?? Infinity)) best = { off, eff: off + pen, s: R.cum[i] + (R.cum[i + 1] - R.cum[i]) * t, i };
    }
    return best;
  }

  /* ------------------------------ Consignes ------------------------------ */
  // Catégorie d'une consigne. Pour les virages, l'angle mesuré sur le tracé décide (légèrement / tournez /
  // fortement / demi-tour), pour que le pictogramme et la phrase correspondent au virage réel.
  function kindOf(x) {
    const s = x.sign;
    if (s === 4) return 'flag';
    if (s === 5) return 'stop';
    if (s === 6) return 'roundabout';
    if (s === 7) return 'keep-right';
    if (s === -7) return 'keep-left';
    if (s === -98 || s === -8 || s === 8) return 'uturn';
    if (s === 0 || s === -6) return 'straight';
    const a = Math.abs(x.delta || 0), side = (x.delta || s) > 0 ? 'right' : 'left';
    if (!x.delta) return (Math.abs(s) === 1 ? 'slight-' : Math.abs(s) === 3 ? 'sharp-' : 'turn-') + (s > 0 ? 'right' : 'left');
    if (a >= 160) return 'uturn';
    return (a < 40 ? 'slight-' : a < 125 ? 'turn-' : 'sharp-') + side;
  }
  const PHRASES = {
    'turn-right': 'tournez à droite', 'turn-left': 'tournez à gauche',
    'slight-right': 'tournez légèrement à droite', 'slight-left': 'tournez légèrement à gauche',
    'sharp-right': 'tournez fortement à droite', 'sharp-left': 'tournez fortement à gauche',
    'keep-right': 'serrez à droite', 'keep-left': 'serrez à gauche', uturn: 'faites demi-tour',
    straight: 'continuez tout droit', roundabout: 'au rond-point', flag: 'vous êtes arrivé à destination', stop: "vous êtes arrivé à l'étape",
  };
  const ord = n => n === 1 ? 'première' : n === 2 ? 'deuxième' : n === 3 ? 'troisième' : n === 4 ? 'quatrième' : n === 5 ? 'cinquième' : n + 'e';
  const kind = x => x.kind || kindOf(x);
  function icon(x) { return kind(x); }
  // pictogramme (contenu d'un <svg viewBox="0 0 24 24">, trait seulement) dessiné selon l'angle réel
  const f1 = v => Math.round(v * 10) / 10;
  function head(x, y, dir) {               // pointe de flèche en (x, y), dirigée selon dir (degrés, 0 = haut)
    const p = a => [f1(x + 4.2 * Math.sin((dir + a) * RAD)), f1(y - 4.2 * Math.cos((dir + a) * RAD))];
    const [a1, b1] = p(145), [a2, b2] = p(-145);
    return `<path d="M${a1} ${b1}L${f1(x)} ${f1(y)}L${a2} ${b2}"/>`;
  }
  function arrow(deg) {                    // tige depuis le bas, puis virage de deg degrés (droite +)
    const A = Math.abs(deg), sg = Math.sign(deg) || 1;
    const x0 = 12 - sg * (A > 100 ? 4.5 : A > 45 ? 3 : A > 10 ? 1.5 : 0), y0 = A > 100 ? 7.5 : A > 45 ? 10 : 11.5;
    const L = A > 100 ? 10 : A > 45 ? 9 : 8, x1 = x0 + L * Math.sin(deg * RAD), y1 = y0 - L * Math.cos(deg * RAD);
    return `<path d="M${f1(x0)} 22V${y0}L${f1(x1)} ${f1(y1)}"/>` + head(x1, y1, deg);
  }
  function iconSvg(x) {
    const k = kind(x), d = x.delta || 0;
    if (k === 'flag') return '<path d="M6 21V4M6 4h11l-2 4 2 4H6"/>';
    if (k === 'stop') return '<path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>';
    if (k === 'uturn') return (d > 0 || x.sign === 8) ? '<path d="M8 22V10a4 4 0 0 1 8 0v8"/>' + head(16, 18, 180) : '<path d="M16 22V10a4 4 0 0 0-8 0v8"/>' + head(8, 18, 180);
    if (k === 'keep-right' || k === 'keep-left') {
      const r = k === 'keep-right' ? 1 : -1;
      return `<path d="M12 22v-7"/><path d="M12 15 ${12 - r * 5} 6" opacity=".4"/><path d="M12 15 ${12 + r * 5} 6"/>` + head(12 + r * 5, 6, r * 29);
    }
    if (k === 'roundabout') {               // entrée par le bas, sortie dans la direction réelle
      const e = Math.max(-145, Math.min(145, d)), cx = 12, cy = 10.5, R = 5;
      const ex = cx + R * Math.sin(e * RAD), ey = cy - R * Math.cos(e * RAD), ox = cx + 11 * Math.sin(e * RAD), oy = cy - 11 * Math.cos(e * RAD);
      return `<circle cx="${cx}" cy="${cy}" r="${R}"/><path d="M12 23v-7.5"/><path d="M${f1(ex)} ${f1(ey)}L${f1(ox)} ${f1(oy)}"/>` + head(ox, oy, e);
    }
    if (k === 'straight') return arrow(0);
    return arrow(Math.max(-150, Math.min(150, d || ((k.includes('right') ? 1 : -1) * (k.startsWith('slight') ? 30 : k.startsWith('sharp') ? 135 : 90)))));
  }
  // nom affiché : numéro de route et nom de rue
  function road(x) { return { ref: x.ref || '', name: x.street && x.street !== x.ref ? x.street : '' }; }
  // phrase (sans distance) : « tournez à droite sur la D 613 », « au rond-point, prenez la deuxième sortie »
  // future = true : phrase précédée d'une distance (« Dans 200 mètres, vous arriverez à destination »)
  function phrase(x, future = false) {
    if (future && x.sign === 4) return 'vous arriverez à destination';
    if (future && x.sign === 5) return "vous arriverez à l'étape";
    let p = PHRASES[kind(x)] || PHRASES.straight;
    if (x.sign === 6) p += x.exit ? `, prenez la ${ord(x.exit)} sortie` : ', continuez';
    if (x.sign === 4 || x.sign === 5) return p;
    // « sur la D 613 », « sur l'A 13 », « sur Avenue de Caen »
    const r = road(x), ref = r.ref ? r.ref.split(/[;,]/)[0].trim().replace(/^([ADNEM])\s?(\d)/, '$1 $2') : '';
    const on = ref ? (/^[AE]\s/.test(ref) ? "l'" : 'la ') + ref : r.name;
    if (on) p += (x.sign === 6 ? ' vers ' : ' sur ') + on;
    return p;
  }
  // distance parlée : « 300 mètres », « 1,5 kilomètre »
  function sayDist(d) {
    if (d >= 950) { const k = Math.round(d / 100) / 10; return `${String(k).replace('.', ',')} kilomètre${k >= 2 ? 's' : ''}`; }
    return `${d >= 200 ? Math.round(d / 50) * 50 : Math.max(10, Math.round(d / 10) * 10)} mètres`;
  }
  // distance affichée : « 300 m », « 1,2 km », « 12 km »
  function fmtDist(d) {
    if (d >= 10000) return Math.round(d / 1000) + ' km';
    if (d >= 1000) return (Math.round(d / 100) / 10).toFixed(1).replace('.', ',') + ' km';
    if (d >= 300) return Math.round(d / 50) * 50 + ' m';
    return Math.max(0, Math.round(d / 10) * 10) + ' m';
  }

  /* --------------------------------- Voix --------------------------------- */
  // annonces avec la synthèse vocale du navigateur (voix française), selon le réglage :
  // 'tout' (toutes les consignes), 'alertes' (recalcul, étapes, arrivée), 'muet'
  const voice = {
    mode: 'tout', v: null,
    // à appeler dans un geste de l'utilisateur (« Démarrer ») : sinon iOS reste muet
    unlock() {
      const S = global.speechSynthesis; if (!S) return;
      try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; S.speak(u); } catch (e) {}
      const pick = () => { const L = S.getVoices(); this.v = L.find(x => /^fr[-_]FR/i.test(x.lang) && /google|amélie|thomas|audrey/i.test(x.name)) || L.find(x => /^fr/i.test(x.lang)) || null; };
      pick(); S.addEventListener?.('voiceschanged', pick);
    },
    say(text, alert = false) {
      const S = global.speechSynthesis;
      if (!S || this.mode === 'muet' || (this.mode === 'alertes' && !alert)) return false;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'fr-FR'; if (this.v) u.voice = this.v; u.rate = 1.03;
      S.cancel(); S.speak(u);
      return true;
    },
    stop() { global.speechSynthesis?.cancel(); },
  };

  /* --------------------------- Recalcul (serveur) --------------------------- */
  // points : [[lon, lat], …] ; heading : cap au départ (degrés), ou un cap par point (null = libre) ; o : options du trajet
  async function route(points, heading, o = {}) {
    const p = { points, profile: 'car', points_encoded: false, instructions: true, locale: 'fr', elevation: false,
      details: ['street_ref', 'toll', 'max_speed'], 'ch.disable': true };
    const priority = [];
    if (o.eviterPeages) priority.push({ if: 'toll == ALL', multiply_by: '0.1' });
    if (o.eviterAutoroutes) priority.push({ if: 'road_class == MOTORWAY', multiply_by: '0.1' });
    if (o.eviterFerries) priority.push({ if: 'road_environment == FERRY', multiply_by: '0' });
    const cm = {};
    if (priority.length) cm.priority = priority;
    if (o.limite > 0) cm.speed = [{ if: 'true', limit_to: String(o.limite) }];   // vitesse maximale des options
    if (cm.priority || cm.speed) p.custom_model = cm;
    const post = async q => { const r = await fetch(GH + '/route', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(q) });
      let d = {}; try { d = await r.json(); } catch (e) {} return { ok: r.ok && d.paths?.length, d }; };
    // cap au départ : évite le demi-tour (le serveur peut refuser les caps : on réessaie sans)
    const hs = Array.isArray(heading) ? heading : heading != null ? [heading] : [];
    let res = hs.some(h => h != null) ? await post({ ...p, headings: points.map((_, k) => hs[k] != null ? Math.round(hs[k]) : 'NaN'), heading_penalty: 300 }) : { ok: false };
    if (!res.ok) res = await post(p);
    if (!res.ok) { const q = { ...p, details: ['street_ref', 'toll'] }; res = await post(q); }
    if (!res.ok) throw new Error(res.d?.message || 'Recalcul impossible');
    return res.d.paths[0];
  }

  /* ------------------------------ Simulation ------------------------------ */
  // fausse voiture qui roule le long du tracé : positions toutes les secondes, légèrement bruitées,
  // à la vitesse prévue par le serveur sur chaque portion.
  //   factor = nombre : vitesse multipliée partout (?sim=1, ?sim=4…)
  //   factor = { auto: true, fast: 20 } (?sim=auto, ?sim=auto40) : vitesse réelle autour des manœuvres
  //     (les ~25 s ou 300 m avant, 100 m après), accélérée ailleurs, sans jamais sauter une zone lente.
  // offRoad() la fait quitter la route quelques secondes pour tester le recalcul.
  class Sim {
    constructor(session, factor = 1) { this.S = session; this.f = factor; this.s = 0; this.off = 0; this.offDir = 0; this.t = null; this.cur = typeof factor === 'number' ? factor : 1; }
    // distance à parcourir pendant cette seconde, à la vitesse v
    advance(R, v) {
      if (typeof this.f === 'number') { this.cur = this.f; return v * this.f; }
      const real = R.ins.filter(x => x.sign !== 0 && x.sign !== -6);
      const nx = real.find(x => x.d > this.s + 1), pv = [...real].reverse().find(x => x.d <= this.s + 1);
      const slow = Math.max(300, v * 25);
      const toNext = nx ? nx.d - this.s : Infinity, since = pv ? this.s - pv.d : Infinity;
      if (toNext <= slow || since < 100) { this.cur = 1; this.step_ = v; return v; }
      // accélère et freine progressivement (×2,5 par seconde au plus ; moitié de la distance restante avant la zone lente)
      const d = Math.max(v, Math.min(v * this.f.fast, (this.step_ || v) * 2.5, (toNext - slow) / 2 + v));
      this.cur = Math.max(1, Math.round(d / v)); this.step_ = d;
      return Math.min(d, toNext - slow + v);
    }
    start() { this.t = setInterval(() => this.step(), 1000); this.step(); }
    stop() { clearInterval(this.t); }
    offRoad() { this.off = 40; }          // s'écarte ~40 s (jusqu'à ce qu'on demande le retour au tracé)
    step() {
      const S = this.S;
      // simPath (« ?sim=…&manque ») : la voiture suit la trace principale sans prendre les sorties vers les bornes
      if (S.o.simPath && !this.alt) this.alt = prepare(S.o.simPath, []);
      const R = this.alt || S.R; if (!R) return;
      if (S.rerouted) { this.s = 0; this.base = null; this.off = 0; S.rerouted = false; this.alt = null; S.o.simPath = null; }
      // à une borne (arrêt en cours) : la voiture attend « Je repars », immobile ; idem en pause (pastille « Simulation »)
      if (S.hold || this.paused) { const P = pointAt(R, this.s); S.fix({ lon: P.ll[0], lat: P.ll[1], acc: 5, speed: 0, heading: P.brg, t: Date.now(), sim: true }); return; }
      const P = pointAt(R, this.s), Q = pointAt(R, Math.min(R.total, this.s + 50));
      const v = clamp((Q.t - P.t) > 0 ? 50 / (Q.t - P.t) : 14, 4, 37);
      let ll = P.ll, h = P.brg;
      if (this.off > 0) {           // s'écarte vers la droite, perpendiculairement, puis s'arrête de bouger le long du tracé
        if (!this.base) { this.base = P.ll; this.baseBrg = (P.brg + 90) % 360; this.offDir = 0; }
        this.offDir++;
        const d = this.offDir * 25, k = this.baseBrg * RAD;
        ll = [this.base[0] + Math.sin(k) * d / (111195 * Math.cos(P.ll[1] * RAD)), this.base[1] + Math.cos(k) * d / 111195];
        h = this.baseBrg; this.off--;
      } else { this.s = Math.min(R.total, this.s + this.advance(R, v)); this.base = null; }
      const n = () => (Math.random() - .5) * 6 / 111195;
      S.fix({ lon: ll[0] + n(), lat: ll[1] + n(), acc: 5, speed: this.off > 0 ? 8 : v, heading: h, t: Date.now(), sim: true });
    }
  }

  /* -------------------------------- Session -------------------------------- */
  // Une navigation en cours. opts : { path, stops, routeOpts, sim (facteur ou 0) }
  // onState(st) à chaque position ; onEvent(type, data) : 'maneuver', 'say', 'reroute', 'rerouted',
  // 'reroutefail', 'stop' (étape atteinte), 'arrive', 'gps' (perdu / retrouvé), 'denied'
  class Session {
    constructor(opts) {
      this.o = opts; this.path = opts.path; this.R = prepare(opts.path, opts.stops);
      this.s = 0; this.sFix = 0; this.tFix = 0; this.v = 0; this.off = 0; this.onRoute = true;
      this.mi = -1; this.offN = 0; this.wrongN = 0; this.rerouting = false; this.lastReroute = 0;
      this.reached = 0; this.arrived = false; this.lastFix = null; this.gpsWeak = false;
      this.disp = { s: 0, brg: this.R.brg[0], ll: this.R.c[0] };
      this.onState = opts.onState || (() => {}); this.onEvent = opts.onEvent || (() => {});
    }
    start() {
      if (this.o.sim) { this.sim = new Sim(this, this.o.sim); this.sim.start(); }
      else if (navigator.geolocation) {
        this.watch = navigator.geolocation.watchPosition(p => this.fix({ lon: p.coords.longitude, lat: p.coords.latitude,
          acc: p.coords.accuracy, speed: p.coords.speed, heading: p.coords.heading, t: p.timestamp }),
          e => { if (e.code === 1) this.onEvent('denied'); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
      }
      // signal perdu : plus de position depuis 6 s (tunnel…) ; la flèche continue à la dernière vitesse
      this.gpsT = setInterval(() => {
        const weak = !this.lastFix || Date.now() - this.lastFix.t > 6000 || this.lastFix.acc > 40;
        if (weak !== this.gpsWeak) { this.gpsWeak = weak; this.onEvent('gps', weak); this.emit(); }
      }, 1000);
      this.update(true);
    }
    stop() {
      this.sim?.stop(); if (this.watch != null) navigator.geolocation.clearWatch(this.watch);
      clearInterval(this.gpsT); clearTimeout(this.rrT); voice.stop(); this.stopped = true;
    }
    // nouvelle position
    fix(f) {
      if (this.stopped || this.arrived) return;
      const prev = this.lastFix; this.lastFix = f;
      if (f.acc > 80 && prev && f.t - prev.t < 10000) return;            // trop imprécise : ignorée
      const p = [f.lon, f.lat], R = this.R;
      let v = f.speed;
      if (v == null || isNaN(v)) v = prev ? hav([prev.lon, prev.lat], p) / Math.max(.5, (f.t - prev.t) / 1000) : 0;
      this.v = v * .6 + this.v * .4;
      // projection : un peu en arrière, loin en avant ; si rien de proche, sur tout le tracé
      const hdg = f.heading != null && !isNaN(f.heading) && this.v > 3 ? f.heading : null;
      let m = project(R, p, this.sFix - 60, this.sFix + Math.max(800, this.v * 40), hdg);
      if (m.off > 60) { const g = project(R, p); if (g.off < m.off - 20) m = g; }
      this.off = m.off;
      const thr = Math.max(30, Math.min(f.acc || 10, 50) * 1.5);
      const wrong = this.v > 4 && f.heading != null && !isNaN(f.heading) && angDiff(f.heading, R.brg[m.i]) > 120;
      this.offN = m.off > thr ? this.offN + 1 : 0;
      this.wrongN = wrong && m.off < thr ? this.wrongN + 1 : 0;
      this.onRoute = this.offN < 2;
      const now = performance.now(), dtf = this.tFix ? (now - this.tFix) / 1000 : 0;
      // hors tracé : la flèche glisse de sa position affichée vers la nouvelle position pendant l'intervalle entre deux positions
      if (dtf > .2) this.period = clamp(this.period ? this.period * .7 + Math.min(dtf, 2.5) * .3 : Math.min(dtf, 2.5), .25, 2.5);
      if (this.onRoute) {
        const s1 = Math.max(this.sFix - 30, m.s);
        // vitesse le long du tracé (sert à la prédiction) : déduite des positions successives, sinon vitesse GPS
        const vt = this.wasOn && dtf > .2 && dtf < 5 ? Math.max(0, (s1 - this.sFix) / dtf) : this.v;
        this.vTrack = this.vTrack == null ? vt : this.vTrack * .4 + vt * .6;
        this.vLast = vt;          // dernière vitesse mesurée : borne la prédiction quand on ralentit
        // retour sur le tracé ou grand saut : raccord en douceur depuis la position affichée (0,4 s)
        if (!this.wasOn || Math.abs(s1 - this.disp.s) > 300) { this.blend = { ll: this.disp.ll.slice(), t0: now }; this.disp.s = s1; }
        this.sFix = s1;
      } else this.llFrom = this.disp.ll.slice();
      this.wasOn = this.onRoute; this.tFix = now;
      // revenu sur le tracé, dans le bon sens, pendant un recalcul dû à un écart : on l'abandonne
      // (pas pour un demi-tour ni pour un ajout / retrait d'étape)
      if (this.rerouting && this.rrWhy === 'off' && this.onRoute && !wrong && m.off < thr / 2) {
        this.rerouting = false; this.rrSeq = (this.rrSeq || 0) + 1; this.onEvent('rerouted', { cancelled: true });
      }
      // Jamais de recalcul automatique : hors du tracé (3 positions) ou à contresens (4 positions), on le signale
      // (événement 'lost') et l'interface propose un guidage de retour vers le tracé ; revenu dessus : 'found'
      // hold : arrêt prolongé (à une borne de recharge) : ni « Hors du tracé » ni « mauvais sens » (manœuvres de parking)
      const lost = this.hold ? null : this.offN >= 3 ? 'off' : this.wrongN >= 4 ? 'wrong' : null;
      if (lost && !this.lost) { this.lost = lost; voice.say(lost === 'off' ? 'Vous avez quitté le tracé' : 'Vous roulez dans le mauvais sens', true); this.onEvent('lost', lost); }
      else if (!lost && this.lost && this.offN === 0 && this.wrongN === 0) { this.lost = null; this.onEvent('found'); }
      this.update();
    }
    // prochaine consigne, annonces, étapes atteintes, arrivée
    update(first = false) {
      const R = this.R, s = this.sFix;
      // étapes atteintes (à 30 m près, sur le tracé)
      while (this.onRoute && this.reached < R.stops.length && s >= R.stops[this.reached].d - 30) {
        const st = R.stops[this.reached++];
        if (st.final) { this.arrived = true; voice.say('Vous êtes arrivé à destination' + (st.name ? ', ' + st.name : ''), true); this.onEvent('arrive', st); this.emit(); return; }
        voice.say(`Étape atteinte : ${st.name || ''}`, true); this.onEvent('stop', st);
      }
      // la consigne « étape » d'un arrêt déjà compté comme atteint (à 30 m près) ne s'affiche plus : sinon, dans les
      // derniers mètres, le bandeau montrait l'arrêt suivant (« 20 m · Arrivée »)
      const lastD = this.reached ? R.stops[this.reached - 1].d : -Infinity;
      let mi = R.ins.findIndex(x => x.d > s + 2 && x.sign !== -6 && !(x.sign === 5 && x.d <= lastD + 31));
      if (mi < 0) mi = R.ins.length - 1;
      const x = R.ins[mi];
      if (x && mi !== this.mi) { const firstOf = this.mi < 0; this.mi = mi; x.dStart = x.d - s; this.onEvent('maneuver', { x, first: firstOf }); }
      if (x && !this.rerouting && !this.lost && !this.hold) this.announce(x, x.d - s, first);
      this.emit();
    }
    announce(x, dd, first) {
      const v = Math.max(this.v, 8), nx = this.R.ins[x.k + 1];
      const farD = v > 25 ? 2000 : v > 15 ? 1000 : 500, midD = Math.max(150, v * 15), nowD = Math.max(30, v * 4.5);
      const chain = nx && nx.sign !== 4 && nx.d - x.d < 150 && x.sign !== 4 ? ', puis ' + phrase(nx) : '';
      const alert = x.sign === 4 || x.sign === 5;
      const say = (lvl, text) => { if (x.said[lvl]) return; x.said[lvl] = 1; x.said.any = 1; if (voice.say(text, alert)) this.onEvent('say', text); };
      if (first && dd > midD) return say('far', `Dans ${sayDist(dd)}, ${phrase(x, true)}`);
      if (dd <= nowD) return alert ? null : say('now', cap(phrase(x)) + chain);     // arrivée : annoncée à l'étape atteinte
      if (dd <= midD && x.dStart > midD * 1.2) return say('mid', `Dans ${sayDist(dd)}, ${phrase(x, true)}${chain}`);
      if (dd <= farD && x.dStart > farD * 1.1 && dd > midD * 1.5) return say('far', `Dans ${sayDist(dd)}, ${phrase(x, true)}`);
    }
    // état pour l'interface
    emit() {
      const R = this.R, s = this.sFix, P = pointAt(R, s), x = R.ins[this.mi] || null;
      const next = R.stops[this.reached] || R.stops[R.stops.length - 1];
      const dest = R.stops[R.stops.length - 1];
      const lim = R.speed.find(q => s >= q.d0 && s < q.d1);
      this.onState({
        s, x, dist: x ? Math.max(0, x.d - s) : 0, after: x && R.ins[x.k + 1] && R.ins[x.k + 1].d - x.d < 150 && x.sign !== 4 ? R.ins[x.k + 1] : null,
        v: this.v, limit: lim ? lim.v : 0, sim: this.sim ? this.sim.cur : 0, onRoute: this.onRoute, rerouting: this.rerouting, lost: this.lost, off: this.off, gpsWeak: this.gpsWeak, arrived: this.arrived,
        next, nextT: Math.max(0, next.t - P.t), nextD: Math.max(0, next.d - s),
        destT: Math.max(0, dest.t - P.t), destD: Math.max(0, dest.d - s),
        stops: R.stops.slice(this.reached).map(q => ({ ...q, inT: Math.max(0, q.t - P.t), inD: Math.max(0, q.d - s) })),
      });
    }
    // Position affichée à chaque image (reprise de LaWatture, roadbook.html) :
    //  - sur le tracé : la flèche avance à la vitesse mesurée le long du tracé et se corrige en douceur (0,4 s)
    //    vers la position prédite depuis la dernière position reçue. Aucun retard ; jamais de recul visible
    //    (en avance, elle attend). Sans nouvelle position, la prédiction s'arrête après 2 s.
    //  - hors du tracé : glissement de la position affichée vers la dernière position reçue.
    //  - cap de la flèche : segment sous le curseur, arrondi sur 5 à 15 m autour des sommets, lissé (0,1 s) ;
    //  - cap de la caméra (D.cam) : vers un point du tracé 100 à 250 m devant (≈ 5 s), lissé (0,3 s) :
    //    la carte anticipe le virage pendant que la flèche reste collée à la route.
    display(dt) {
      const R = this.R, D = this.disp, f = this.lastFix, now = performance.now();
      const ease = tau => 1 - Math.exp(-dt / tau);
      if (D.cam == null) D.cam = D.brg;
      if (this.onRoute || !f) {
        // vitesse moyennée, mais jamais beaucoup plus que la dernière mesurée (freinage : pas d'avance à rattraper)
        const vt = this.arrived ? 0 : Math.max(0, Math.min(this.vTrack ?? this.v, (this.vLast ?? this.v) * 1.3 + 2)), since = this.tFix ? (now - this.tFix) / 1000 : 0;
        // prédiction limitée à un peu plus que l'intervalle habituel entre deux positions (2 s au plus)
        const horizon = Math.min(2, (this.period || 1) * 1.25);
        const pred = this.sFix + vt * Math.min(since, horizon);
        const adv = D.s + (since < horizon ? vt * dt : 0);
        let next = adv + (pred - adv) * ease(.4);
        if (next < D.s) next = D.s;
        D.s = clamp(next, 0, R.total);
        let ll = pointAt(R, D.s).ll;
        if (this.blend) {
          const b = (now - this.blend.t0) / 400;
          if (b >= 1) this.blend = null;
          else { const e = b * (2 - b), a = this.blend.ll; ll = [a[0] + (ll[0] - a[0]) * e, a[1] + (ll[1] - a[1]) * e]; }
        }
        D.ll = ll;
        const v = Math.max(this.v, 0);
        D.brg = angLerp(D.brg, roadHeading(R, D.s, clamp(v * .4, 5, 15)), ease(.1));
        const ahead = Math.min(R.total, D.s + clamp(v * 5, 100, 250));
        if (ahead - D.s > 5) D.cam = angLerp(D.cam, bearing(D.ll, pointAt(R, ahead).ll), ease(.3));
      } else {
        const a = this.llFrom || D.ll, k = Math.min(1, this.tFix ? (now - this.tFix) / 1000 / (this.period || 1) : 1);
        D.ll = [a[0] + (f.lon - a[0]) * k, a[1] + (f.lat - a[1]) * k];
        if (f.heading != null && !isNaN(f.heading) && this.v > 2) D.brg = angLerp(D.brg, f.heading, ease(.3));
        D.cam = angLerp(D.cam, D.brg, ease(.3));
      }
      return D;
    }
    remainingStops() { return this.R.stops.slice(this.reached); }
    // nouveau tracé qui part de la position actuelle (retour vers le tracé, recalcul demandé) ; stops : étapes restantes
    restart(path, stops) {
      this.path = path; this.R = prepare(path, stops);
      this.sFix = 0; this.disp.s = 0; this.blend = { ll: this.disp.ll.slice(), t0: performance.now() }; this.reached = 0; this.mi = -1;
      this.offN = 0; this.wrongN = 0; this.onRoute = true; this.wasOn = false; this.lost = null; this.rerouted = true;
    }
    // Nouveau tracé qui reprend exactement le tracé actuel jusqu'à la position (ajout ou retrait d'un détour de recharge) :
    // aucune requête, la position et les étapes déjà atteintes sont gardées. stops : toutes les étapes (atteintes comprises), avec ci.
    replace(path, stops) {
      const p = this.lastFix ? [this.lastFix.lon, this.lastFix.lat] : pointAt(this.R, this.sFix).ll;
      this.path = path; this.R = prepare(path, stops);
      const m = project(this.R, p, this.sFix - 300, this.sFix + 300), ds = m.s - this.sFix;
      this.sFix = m.s; this.disp.s = clamp(this.disp.s + ds, 0, this.R.total);
      this.mi = -1; this.offN = 0; this.wrongN = 0; this.lost = null; this.rerouted = false;
      this.update();
    }
    // recalcul depuis la position actuelle vers les étapes restantes (liste remplaçable : ajout / retrait d'étape)
    // why : 'off' (hors du tracé), 'wrong' (à contresens), 'user' (étapes ou options changées)
    async reroute(f = this.lastFix, stops = this.remainingStops(), why = 'user') {
      // pas encore de position : on part du point du tracé où l'on en est
      if (!f) { const P = pointAt(this.R, this.sFix); f = { lon: P.ll[0], lat: P.ll[1], heading: P.brg }; }
      if (!stops.length) return;
      this.rerouting = true; this.lastReroute = Date.now(); this.rrWhy = why;
      const seq = this.rrSeq = (this.rrSeq || 0) + 1;
      this.onEvent('reroute'); if (why !== 'user') voice.say("Recalcul de l'itinéraire", true);
      this.emit();
      try {
        const head = f.heading != null && !isNaN(f.heading) && this.v > 3 ? f.heading : null;
        const path = await route([[f.lon, f.lat], ...stops.map(q => [q.lon, q.lat])], head, this.o.routeOpts);
        if (seq !== this.rrSeq || this.stopped) return;
        this.restart(path, stops.map((q, j) => { const { ci, ...r } = q; return { ...r, wp: j + 1 }; }));
        this.rerouting = false;
        this.onEvent('rerouted', { path }); this.update(true);
      } catch (e) {
        if (seq !== this.rrSeq) return;
        this.rerouting = false; this.onEvent('reroutefail', { e, why }); this.emit();
        if (why !== 'user') this.rrT = setTimeout(() => { if (!this.onRoute && !this.stopped) this.reroute(undefined, undefined, why); }, 10000);
        else throw e;
      }
    }
  }
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);

  global.LW2.guidage = { prepare, pointAt, project, segAt, waypointIdx, phrase, icon, iconSvg, road, fmtDist, sayDist, route, voice, Session, hav, bearing };
})(window);
