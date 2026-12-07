# Styles de carte jour / nuit (OpenFreeMap)

**Page d'accueil de démonstration** : `index.html` (MapLibre GL + les styles ci-dessous).
En ligne : https://alexkiddos.github.io/test/ (si GitHub Pages sert la branche `main`).
Thème jour / nuit automatique (ou forcé dans le menu ☰), fond Standard ou Carto,
bornes de recharge de la Base nationale IRVE avec leur disponibilité, recherche d'adresse (Photon),
options du trajet et filtres enregistrés dans le navigateur.

## Bornes de recharge (Base nationale IRVE)

Source : [Base nationale des points de recharge (IRVE)](https://www.data.gouv.fr/datasets/685965d0ab901919e14a4a1b),
publiée par le Point d'accès national (transport.data.gouv.fr), Licence Ouverte.

- `outils/irve_build.py` télécharge le CSV **statique** (stations, puissance) et le CSV **dynamique**
  (état / occupation de chaque point de charge), puis produit des fichiers compacts.
- `.github/workflows/irve.yml` le lance **toutes les 10 min** (statique refait toutes les 20 h)
  et publie le résultat sur la branche **`data`** (un seul commit réécrit à chaque passage).
  Le cron de GitHub n'étant pas fiable à cette fréquence, chaque exécution boucle ~5 h 30 puis
  se relance elle-même ; un cron horaire sert de filet si la chaîne s'arrête.
- Positions vérifiées : une borne hors de la métropole et des outre-mer est écartée, sauf si
  latitude et longitude inversées la replacent en France (elles sont alors remises dans l'ordre).
- Réseaux : un nom rare qui commence par un réseau connu y est rattaché
  (« 50five-S Agen, Av. … » → 50five) ; « AC 22 kW » et autres puissances → « Réseau inconnu ».
  Lancement manuel : onglet *Actions* → *Données IRVE* → *Run workflow*.
- L'appli lit sur `https://raw.githubusercontent.com/alexkiddos/test/data/` :
  `stations.json` au démarrage (~350 Ko compressé : position, puissance, points, réseaux),
  `details.json` à la première ouverture de la liste (nom du lieu, adresse) et
  `status.json` toutes les 2 min (~120 Ko ; recalcul de la carte seulement s'il a changé). En local : `index.html?data=out/` après
  `python3 outils/irve_build.py --out out`.

Sur la carte :

| Couleur | Signification |
|---|---|
| gris | pas de donnée de disponibilité (station absente du flux dynamique, statut inconnu ou de plus de 7 jours) |
| vert | au moins un point de charge libre et en service |
| rouge | aucun point libre (tous occupés, réservés ou hors service) |

| Puissance max de la station | Icône |
|---|---|
| < 22 kW (ou inconnue) | petit point |
| 22–49 kW | point moyen |
| 50–149 kW | rond + éclair |
| ≥ 150 kW | grand rond + éclair |

**Lisibilité selon le zoom** : la carte est découpée en cases de 56 px à l'écran. Dans chaque case,
la station la mieux classée est affichée en icône, les deux suivantes en point (sauf si elles touchent
une icône), les autres sont masquées. En zoomant, les cases rétrécissent sur le terrain et la carte
se remplit progressivement.

| Zoom | Affichage |
|---|---|
| < 8 (pays, région) | une station rapide par case, en point coloré |
| 8 à 11 (département, ville) | une icône par case + 2 points |
| ≥ 12 | toutes les stations |

Classement : rapides (≥ 50 kW) d'abord, puis dispo live libre > occupée > sans donnée,
puis puissance, puis nombre de points. Réglages en tête du bloc « Sélection par secteur »
de `index.html` (`CELL`, `DOTS`, `BOLT_ZOOM`, `Z_ALL`).

**Clic sur une station** : l'icône grossit avec un anneau blanc, les autres s'atténuent, et une fiche
s'ouvre en bas (réseau, lieu, adresse, puissance, disponibilité, boutons Partager et Itinéraire).
Toucher la carte ailleurs ou fermer la fiche désélectionne.

**Favoris** (puces Domicile / Travail / Modifier de la recherche) : Domicile et Travail mènent
directement à l'adresse enregistrée, ou ouvrent le choix de l'adresse s'ils ne sont pas encore définis.
« Modifier » ouvre la liste des favoris : renommer, changer l'adresse, supprimer, ajouter un lieu,
et les afficher ou non sur la carte. Enregistrés dans le navigateur (`ve:bookmarks`).

Les stations à moins de 80 m les unes des autres (même parking, même aire, ou un identifiant
par point de charge chez certains producteurs) sont fusionnées en une seule icône : puissance max,
points additionnés, réseaux listés.

Les données dynamiques sont du quasi temps réel : fréquence de chaque opérateur + 10 min de
workflow + 5 min de cache GitHub.

Les tâches planifiées GitHub sont suspendues après 60 jours sans activité sur le dépôt :
les relancer depuis l'onglet *Actions* si besoin.

## Itinéraire (aperçu, étapes, points de passage)

Moteur : GraphHopper de LaWatture (`api.lawatture.fr`) via `js/routage.js`, copie de
`LaWatture_beta/js/routage.js` (garder les deux identiques, sauf l'initialisation de `LW2` et le détail
`max_speed` — limitations de vitesse pour le guidage — demandé ici seulement).
Le **tracé estimé** ignore les options du trajet (péages, autoroutes, ferries) : profil voiture par
défaut, mode le plus rapide de GraphHopper, étapes et points de passage compris. Les options ne
servent qu'au calcul complet de « Planifier ».

- **Fiche « Destinations »** (façon ABRP) : ouverte par un résultat de recherche, Domicile / Travail
  ou les boutons Itinéraire. Départ : ma position si elle est en France, sinon le domicile.
  « + Ajouter une étape », « Inverser », « Planifier » (calcul complet avec les variantes, voir plus bas).
- **Tracé estimé** fin, bleu clair, avec son étiquette.
- **Repères** (comme ABRP) : même bulle blanche pour le départ (flèche bleue), les étapes (repère noir)
  et l'arrivée (drapeau noir).
- **Glisser le tracé** (comme ABRP) : un point blanc, accroché à la route la plus proche, suit le
  doigt et le tracé se redessine à travers lui ; appliqué au lâcher. Un point de passage se déplace
  de la même façon. **Cliquer un point de passage** le retire.
- **Repère sur la carte** (clic droit, appui long) : « + Ajouter au trajet » insère une étape au
  meilleur endroit. L'étape (goutte blanche à pictogramme noir, comme ABRP) se **déplace** en la faisant glisser, comme un point de
  passage : le tracé la suit, appliqué au lâcher, et la liste affiche sa nouvelle adresse.
- **Tactile** : pour ajouter ou déplacer un point de passage ou une étape, rester appuyé sur le tracé
  ou le repère jusqu'à la vibration (~0,45 s ; le repère se soulève), glisser sans lever le doigt,
  relâcher à l'endroit voulu. Un doigt qui bouge avant la vibration fait défiler la carte.
- **Fiche repliable** : glisser la poignée ou l'en-tête « Destinations » vers le bas ne laisse que
  l'en-tête (comme ABRP) ; vers le haut, ou un toucher sur la poignée, la déplie.
- **Recentrer** : affiché quand on a bougé la carte et que le trajet n'est plus entièrement visible.

Peu de requêtes : le trajet est gardé en tronçons ; un changement ne recalcule que le tronçon
touché (1 requête courte), d'abord en mode rapide puis en `pass_through` seulement si le tracé fait
demi-tour au point de passage. Pendant un glissé : une seule requête à la fois, relancée seulement
si le point a bougé d'au moins 30 px ; un retrait reprend le tronçon d'avant dans le cache (0 requête).

## Trajet planifié (après « Planifier »)

Batterie et recharges selon le mode (voir « Modes » plus haut).

- **Variantes** : `LW2.routage.variantes` (le plus rapide, sans péage, le plus court, autres couloirs
  `alternative_route`). Avec des étapes, GraphHopper ne donne pas d'autres couloirs : ils sont demandés
  tronçon par tronçon, chacun remplaçant son tronçon dans le trajet le plus rapide. Doublons retirés
  (même distance à 1 % et même durée à 1,5 min), tri par durée, 3 au plus. Le **tracé estimé** (mode rapide,
  sans les options) est toujours l'une des 3 : avec « Éviter les péages » (réglage par défaut) il peut
  passer par une autoroute à péage ; il est alors marqué « Péages » et la variante choisie par défaut
  est la plus rapide qui respecte les options.
- **À la souris** : glisser le carrousel, la molette ou les points du pager changent de variante.
- **Sur la carte** : tracé choisi épais et bleu soutenu, variantes en bleu clair plus large ; les bornes
  rapides à moins de 5 km du tracé choisi passent par-dessus (couches `rt-chargers-z*`) ; les autres gardent
  leurs couleurs mais s'affichent plus petites. Même hiérarchie que la carte (une icône par case, quelques points, le reste masqué)
  avec des cases plus grandes (`RT_CH` : 80 px, 3 points) et des icônes dès le zoom 6, pour laisser
  voir le tracé ; elles se densifient en zoomant.
- **Fiche repliée** : une carte par variante (durée, distance, arrivée, route principale) ;
  glisser la carte = changer de variante. Sur la carte, la variante choisie en bleu, les autres en
  bleu clair avec une bulle d'écart relative à la variante choisie (« −8 min · Le plus rapide »,
  « +3 min »). **Toucher un tracé bleu clair ou sa bulle** le choisit.
- **Fiche dépliée** (poignée vers le haut, ou toucher la carte de variante) : frise des étapes avec
  les heures de passage, la durée, la distance et les routes de chaque tronçon (`street_ref`),
  « Péages » / « Sans péage » (`toll`).
- **Toucher le départ** : « Maintenant » ou « Partir à… » (jour + heure). **Toucher une étape** :
  « Au plus tôt », « Partir à… » ou « Rester… » (15 min à 2 h) ; les heures suivantes sont décalées.
  « Bornes à proximité » ouvre la liste des bornes autour du lieu. **Toucher l'arrivée** ouvre
  directement les bornes autour.
- **Bornes sur le trajet** : la liste habituelle (mêmes filtres), réduite aux stations à moins de
  5 km du tracé choisi (rapides ≥ 50 kW par défaut), groupées par tronçon et triées dans l'ordre du
  trajet ; point kilométrique, détour estimé, « + » l'ajoute comme étape (✓ ensuite) et le trajet
  est recalculé. Le bouton « Itinéraire » de la fiche station devient « Ajouter au trajet ».
- **Variantes** (liste) : chaque variante avec l'heure à chaque étape ; toucher = choisir.
- **Enregistrer** : trajet gardé dans le navigateur (`ve:plans`, 20 au plus), retrouvé dans la
  recherche. **Partager** : résumé + lien Google Maps. **Démarrer** : guidage dans l'appli (voir plus bas).
- Modifier une étape, un point de passage ou les options du trajet recalcule les variantes en
  gardant la variante choisie si elle existe encore. « Retour » revient à la fiche « Destinations ».

## Modes : guidage seul, VE, planificateur VE

Choisis sur l'accueil (carte sous les favoris, à la place du choix de véhicule d'ABRP) ou en tête des
« Options du trajet » ; gardé dans le navigateur (`ve:mode`).

| Mode | Ce qui change |
|---|---|
| **Guidage** | aucune notion électrique : bornes masquées sur la carte, pas de batterie, pas de bornes sur le trajet |
| **VE** | batterie prévue à chaque étape, à l'arrivée et à chaque borne de la liste « Bornes sur le trajet » ; alerte « Batterie vide vers le km N » ; les prévisions deviennent négatives (« −12 % », en rouge) quand l'autonomie ne suffit pas ; les recharges sont choisies par l'utilisateur (« + » d'une borne) |
| **Planificateur** | arrêts de recharge calculés automatiquement, recalculés pendant le guidage |

- **Véhicule** (`ve:car`) : batterie utile (kWh), consommation (kWh/100 km), puissance de charge max (kW) ;
  demandé au premier passage en mode VE ou planificateur. Batterie au départ : barre verte de l'accueil (`ve:navSoc`,
  même réglage que la pastille batterie du guidage).
- **Planificateur** : roule tant que la batterie suffit, sinon choisit parmi les bornes rapides (≥ 50 kW, filtres de
  réseaux respectés) à moins de 3 km du tracé et atteignables avec 10 % la plus lointaine, en favorisant 150 kW et plus et
  les bornes libres ; charge ce qu'il faut pour la suite + 3 %, plafonné selon « Arrêts recharge » (Optimal 80 %,
  Moins 90 %, Minimum 100 %) ; « Charge à l'arrivée » est le niveau visé à destination. Durée de charge : puissance
  de la borne plafonnée par la voiture, qui baisse au-delà de 50 puis 80 %.
- **Recharge dans le trajet planifié** : carte verte dans la frise (heures, % à l'arrivée → % au départ, durée, détour),
  repère éclair vert sur la carte ; la toucher : « Choisir une autre borne » ou « Retirer » (le planificateur en
  cherche alors une autre). Les bornes choisies sont gardées d'une variante à l'autre et dans les trajets enregistrés.

### Recharges en détour (trace secondaire)

Ajouter une borne ne modifie jamais la trace principale : un détour est calculé à part (1 requête : point du tracé
~4 km avant → borne → point ~4 km après, avec les caps pour éviter les demi-tours), réduit à la portion qui quitte
vraiment le tracé (sortie calée sur la manœuvre « serrez à droite… »). Il est dessiné en **trace secondaire** (vert,
pointillé, liseré blanc). Le guidage suit le tracé recomposé (principal → détour → principal) avec les consignes du
détour ; ajouter une borne pendant le guidage ne recalcule rien d'autre, en retirer une ne fait aucune requête.
En mode planificateur, changer la batterie pendant le guidage (ou retirer / ajouter une borne) recalcule les recharges
à venir depuis la position ; à une borne atteinte, la batterie est comptée au niveau prévu (réglable).
Sortir du tracé ne recalcule rien : voir « Hors du tracé » dans la section Guidage.
La projection GPS tient compte du cap : un aller-retour dans la même rue (borne en impasse) n'est pas pris pour un
contresens.

### Fond de carte pendant le guidage

Bouton « calques » au-dessus du haut-parleur : Standard / Carto / Liberty et thème Auto / Jour / Nuit, sans quitter
le guidage (tracé, partie parcourue et détours redessinés).

### Masquer le tracé pendant sa construction

Bouton œil (en bas à droite de la carte, fiche « Destinations » ou trajet planifié) : **toucher** = tracé estompé
(trait pâle sans liseré, jusqu'au toucher suivant) ; **rester appuyé** (ou touche H au clavier) = tracé, détours,
étiquettes et bornes cachés tant qu'on appuie, pour lire les routes du fond de carte.

## Guidage (après « Démarrer »)

Moteur : `js/guidage.js` (sans dépendance à la page) ; interface et caméra dans `index.html` (bloc « Guidage »).
« Démarrer » fige la variante choisie (tracé, consignes GraphHopper, étapes) ; tout le reste est un calcul de
position sur ce tracé, sans requête, sauf les recalculs.

- **Position** : GPS haute précision (`watchPosition`) ; positions trop imprécises (> 80 m) ignorées. Projection
  sur le tracé dans une fenêtre autour de la dernière position (un tracé qui repasse près de lui-même ne fait pas
  sauter la flèche). Comme dans LaWatture (`roadbook.html`) : à chaque image, la flèche avance le long du tracé à la
  vitesse mesurée et se corrige en douceur vers la position prédite (pas de retard, jamais de recul ; raccord de
  0,4 s en revenant sur le tracé). Cap de la flèche : celui de la route sous elle, arrondi au passage des virages ;
  la caméra vise un point 100 à 250 m devant et anticipe les virages.
- **Partie parcourue** : grisée par-dessus le tracé bleu, coupée exactement sous la flèche par un dégradé
  (`line-gradient`, tronçons de 10 km pour la précision), sans renvoyer de géométrie à chaque image.
- **Bandeau** (comme ABRP, bleu nuit) : pictogramme de la manœuvre (n° de sortie au rond-point), distance,
  cartouche de route (A/N rouge, D jaune, E vert) et nom de la rue ; la consigne suivante glisse à sa place.
  Bande « Puis ↰ » en bas du bandeau si deux manœuvres se suivent de près. Sous le bandeau : pastille batterie
  et « Signal GPS faible » (plus de position depuis 6 s ou précision > 40 m).
- **Vitesse** : bulle ronde en bas à gauche, juste au-dessus du panneau, avec le panneau de limitation en
  surimpression quand le serveur la donne ; la bulle passe en rouge au-delà de la limite + 2 km/h.
- **Annonces vocales** (synthèse vocale du navigateur, voix française) : à ~2 km / 1 km / 500 m selon la vitesse,
  puis ~15 s avant, puis au moment de tourner ; enchaînées (« …, puis tournez à gauche ») si la suivante est proche.
  Bouton haut-parleur : Tout → Alertes (recalcul, étapes, arrivée) → Muet (`ve:navVoice`).
- **Caméra** : suit la voiture, carte orientée dans le sens de la marche et inclinée, voiture en bas de l'écran,
  zoom selon la vitesse (plus près avant une manœuvre). Un geste sur la carte la libère : « Recentrer »,
  retour seul au suivi après 10 s. Bouton aperçu : tout le trajet restant, nord en haut.
- **Panneau du bas** (comme ABRP) : temps jusqu'au prochain arrêt en gros, heure et distance, prochain arrêt.
  Déplié (toucher ou glisser la poignée) : prochain arrêt (bouton « passer »), « N arrêts de plus », arrivée ;
  Ajouter un arrêt (bornes sur le trajet ou recherche d'un lieu), Partager mon arrivée, Options du trajet, **Fin**.
  Feuille « Arrêts » : heures et tronçons entre les arrêts, retirer une étape.
- **Aucun recalcul automatique.** **Hors du tracé** (3 positions au-delà de ~30 m) ou **à contresens** (4 positions) :
  annonce vocale, bandeau gris « Hors du tracé · Tracé à 270 m » avec le bouton **« Me guider vers le tracé »**
  (consignes et limitation de vitesse suspendues). Revenu seul sur le tracé : le bandeau disparaît.
  Le bouton calcule un seul trajet de retour (1 requête), de la position avec le cap vers un point de la trace
  principale ~1 km plus loin, rejoint dans le bon sens, jamais au milieu d'un détour de recharge à venir ni au-delà
  de la prochaine étape ; il est dessiné en trace secondaire. La trace principale et les recharges ne changent pas.
- **Recalcul complet seulement sur demande** : étape ajoutée par recherche, étape retirée, options du trajet changées
  (bandeau « Recalcul de l'itinéraire… », depuis la position, avec le cap). Les bornes restantes sont alors des étapes
  de la nouvelle trace principale.
- **Détour de recharge commencé** (on roule sur le détour) : figé, ni retiré ni remplacé par le planificateur.
- **Sortie vers une borne manquée** (modes VE) : on continue sur la trace principale après la sortie du prochain détour.
  Reconnu dès la 1re ou 2e position (pas de « Hors du tracé ») : le détour est retiré, le guidage continue sur la trace
  principale sans recalcul, et un bandeau propose **« Revenir à la borne »** (1 requête : position → borne → trace
  principale ~3 km plus loin, temps supplémentaire affiché) ou **« Autre borne »** (planificateur : meilleure borne
  suivante, avec sa distance et la batterie à l'arrivée ; mode VE : liste des bornes à venir). Le choix par défaut
  (Options du trajet → « Sortie vers une borne manquée » : Autre borne / Revenir / Demander, `ve:missDef`) est
  appliqué sans réponse au bout de 15 s (barre de compte à rebours) ; « Autre borne » ne s'applique seul qu'en mode
  planificateur, et devient « Revenir » si aucune autre borne n'est atteignable.
- **Batterie** (modes VE, comme ABRP) : pastille du niveau actuel sous le bandeau ; la toucher ouvre « Batterie du véhicule »
  (−, barre verte à glisser, +). Panneau replié : prochain arrêt avec la batterie prévue à son arrivée (et le niveau
  visé pour une recharge) ; déplié : « N arrêts », arrivée (heure avec les temps de charge, batterie prévue), même barre.
  Consommation : profil du véhicule (`ve:car`) ; le niveau baisse avec la distance roulée ; dernier niveau réglé gardé (`ve:navSoc`).
- **Consigne suivante** : si la manœuvre d'après est à moins de 150 m, bande « Puis ↰ rue … à 80 m » en bas du bandeau.
- **Étapes** : « Étape atteinte » à 30 m ; **arrivée** : bandeau vert, « Terminer ». Écran maintenu allumé (`wakeLock`).
- **Simulation** : `index.html?sim=1` (ou `?sim=4`, 4 fois plus vite) fait rouler une voiture le long du tracé.
  `?sim=auto` : vitesse réelle autour des manœuvres (les ~25 s avant, 100 m après), ×20 ailleurs (`?sim=auto40` : ×40),
  avec accélération et freinage progressifs.
  Une pastille indique la vitesse de simulation ; les annonces s'affichent aussi en sous-titre, et
  « Simulation : sortir du trajet » (panneau déplié) teste le recalcul.
- Limites : sur iPhone, une appli web n'a pas le GPS écran éteint ou en arrière-plan ; pas d'info trafic ;
  les voies (flèches par voie) ne sont pas fournies par le serveur.

Deux styles MapLibre, jour et nuit. Ils utilisent les tuiles, polices et icônes
d'OpenFreeMap (schéma OpenMapTiles), sans clé d'API.

| Fichier | Rôle |
|---|---|
| `index.html` | page d'accueil (carte + feuilles « Options du trajet », « Trouver des bornes », « Filtres », « Destinations ») |
| `js/routage.js` | recherche et calcul d'itinéraires GraphHopper (copie de LaWatture_beta) |
| `js/guidage.js` | guidage : projection GPS sur le tracé, consignes, annonces vocales, recalcul, simulation |
| `styles/day.json` / `styles/night.json` | styles jour / nuit |
| `styles/day-carto.json` / `styles/night-carto.json` | variante : tracé coloré des routes d'[openstreetmap-carto-de](https://github.com/giggls/openstreetmap-carto-de) (autoroutes orange à bande centrale jaune, voies rapides roses à bande blanche, nationales roses, D pêche/jaune, rues blanches, chemins colorés) |
| `styles/shields*.json/png` | sprite des cartouches de routes (rouge A/N, jaune D, vert E) |
| `styles/outils/build_styles.py` | génère les deux styles (palettes dans `PALETTES`) |
| `styles/outils/make_shields.py` | génère le sprite des cartouches |
| `outils/irve_build.py` | construit les fichiers de bornes depuis la Base nationale IRVE |
| `.github/workflows/irve.yml` | lance `irve_build.py` toutes les 10 min, publie sur la branche `data` |

Les styles chargent les cartouches depuis ce dépôt :
`https://raw.githubusercontent.com/alexkiddos/test/main/styles/shields`

## Régénérer

```bash
cd styles
python3 outils/make_shields.py                        # sprite des cartouches
python3 outils/build_styles.py                        # styles, cartouches chargées depuis GitHub
python3 outils/build_styles.py ./styles/shields       # styles, cartouches en chemin relatif (si hébergés avec l'appli)
```

## Tester dans Maputnik

https://maplibre.org/maputnik/ → **Open** → glisser `styles/day.json`, `styles/night.json`, `styles/day-carto.json` ou `styles/night-carto.json`.

Ou coller dans le champ **Style URL** : `https://raw.githubusercontent.com/alexkiddos/test/main/styles/<fichier>.json`

L'ancienne application qui était dans ce dépôt est conservée dans la branche `ancien-main`.

## Application installable (PWA)

L'appli s'installe comme une application (Android, Chrome/Edge sur ordinateur : menu ☰ → « Installer
l'application » ; iPhone/iPad : Partager → « Sur l'écran d'accueil »). Elle s'ouvre alors en plein écran.

- `manifest.webmanifest` : nom, icônes (`assets/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`
  pour les icônes découpées d'Android, `apple-touch-icon.png` pour iOS), raccourci « Bornes autour de moi »
  (`?vue=bornes`).
- `sw.js` (service worker) : démarrage plus rapide et usage hors ligne.
  - appli (HTML, JS, styles) : **réseau d'abord** (délai 2,5 s) puis cache — une mise à jour poussée est prise
    au prochain chargement, rien à incrémenter dans `sw.js` ;
  - MapLibre (version figée), polices, tuiles / glyphes / sprites OpenFreeMap (URL versionnées) : **cache
    d'abord** ; tuiles plafonnées à 2 500 (les plus anciennes partent d'abord) ;
  - `stations.json` / `details.json` : servis **tout de suite depuis le cache** puis rafraîchis en arrière-plan ;
    si `status.json` annonce une autre version, l'appli les redemande avec `&fresh=1` (réseau forcé) ;
  - `status.json` (dispo en direct) : réseau d'abord (4 s), sinon dernier statut connu ;
  - recherche d'adresses et itinéraires : réseau seulement.
- Hors ligne : la carte déjà vue et les bornes restent affichées, un message prévient de la perte et du
  retour du réseau ; la dispo est rechargée au retour.
- Démarrage : écran logo (même fond que l'écran de lancement de l'appli installée) pendant la
  géolocalisation, demandée dès le début de la page (`window.__geo`) ; la carte est posée directement sur
  la position (créée directement dessus si elle est déjà connue) et le logo reste jusqu'à ce que le fond de
  carte de la zone soit chargé et dessiné (au plus 5 s de plus sur réseau lent) — pas de saut de carte.
  L'index des tuiles OpenFreeMap est préchargé dès le début de la page. Refus ou pas de GPS : le logo
  s'efface dès que la dernière vue est dessinée ; au plus 10 s en tout (invite d'autorisation sans réponse).
- Changer la structure des caches (noms, stratégies) : incrémenter `V` dans `sw.js` pour purger les anciens.

## Filtres : réseaux de recharge

- **Réseaux regroupés** : la base IRVE nomme souvent un même réseau de plusieurs façons (« 50five-S <site> »
  pour chaque site, « Electra A7 », « TotalEnergies Marketing »…). Une variante est rattachée au réseau dont
  le nom est le début du sien (suivi d'une espace, d'un tiret, d'une virgule ou d'une parenthèse) : ~700 noms
  → ~510 réseaux. **Jamais pour IZIVIA** (IZIVIA, IZIVIA FAST, IZIVIA MAX… restent séparés) ni sous un mot
  générique (`NO_GROUP` : hotel, parking, camping…). Les filtres enregistrés avec d'anciens noms exacts sont
  ramenés au réseau regroupé.
- **Uniquement / Exclure** : n'afficher que ces réseaux, ou les masquer (carte, liste, trajet planifié).
- **Recherche** (sans accents ni majuscules) dans toute la France, variantes comprises : bornes « ici » et
  « en France » pour chaque réseau. La sélection reste épinglée en haut (✕ pour retirer).
- **Dans la zone affichée** : réseaux présents sur la carte, triés par nombre de bornes, comptés avec les
  autres filtres (puissance, points de charge).
- **Mes réseaux** : sélections enregistrées (`ve:netPresets`) ; appui = appliquer / retirer, appui long ou
  clic droit = renommer, remplacer par la sélection actuelle, supprimer.
- **Tous les réseaux** : liste complète A→Z avec index de lettres, variantes dépliables.
