# LaWatture — itinéraires, guidage et recharge des véhicules électriques

Application web installable (PWA, nom affiché « LaWatture ») : carte MapLibre GL, itinéraires et guidage
pas à pas, bornes de recharge en direct, prévision de batterie et recharges proposées sur le trajet.

En ligne : **https://alexkiddos.github.io/LaWatture/** (GitHub Pages, branche `main`).

- Deux modes : **Guidage** (par défaut à la première ouverture) et **Électrique** (batterie, recharges) — voir « Modes ».
- Thème jour / nuit automatique (ou forcé dans le menu ☰), fond Standard, Carto ou Liberty.
- Bornes de recharge de la Base nationale IRVE avec leur disponibilité, filtres par réseau et par puissance.
- Recherche d'adresse : Photon et Base Adresse Nationale interrogés en parallèle (la liste s'affiche dès la première réponse).
- Péages estimés, variantes d'itinéraire, étapes, guidage vocal, simulation de trajet (`?sim=1`).
- Options du trajet, favoris et profils véhicule enregistrés dans le navigateur (clés `ve:*`).
- **Transfert d'un appareil à l'autre** sans serveur ni fichier : menu ☰ → « Copier mon lien de transfert », puis ouvrir le lien
  sur l'autre appareil (ou « Importer un lien ou un code »). Favoris, trajets, véhicules, filtres et réglages sont compressés
  dans le fragment `#import=…` de l'adresse (jamais envoyé à un serveur) ; « Fusionner » garde les données locales et ajoute
  les autres (par `id`), « Remplacer » prend celles du lien. Code dans `js/transfert.js`, tests dans `tests/transfert.spec.js`.

### Historique du dépôt

Cette version a été développée dans `alexkiddos/test` puis importée ici le 8 décembre 2026 (historique de `test`
repris sur `main`). L'ancienne application LaWatture (`roadbook.html`, etc.) est conservée sur la branche
**`ancien-main`** ; les autres branches d'avant l'import sont inchangées.

Les deux sites étant sur le même domaine (`alexkiddos.github.io`), ils partagent les réglages enregistrés dans le
navigateur (favoris, véhicule, mode…).

## Paysage (téléphone couché, tablette, ordinateur)

Dès que l'écran est plus large que haut et fait au moins 700 px de large (`body.land`), l'interface prend la
disposition d'ABRP :

- les feuilles (recherche, repère, trajet, options…) deviennent un **panneau flottant à gauche** (360 px ; 420 px à
  partir de 1100 × 600, 460 px à partir de 1500 × 700), la carte
  occupe le reste ; cadrages et recentrages tiennent compte du panneau (`sheetL()`) au lieu de la feuille du bas ;
- boutons de carte sur le **bord droit** : menu en haut ; bornes et position en bas, bouton œil juste à côté ;
- **guidage** : bandeau de manœuvre et panneau d'arrivée forment la colonne de gauche (le panneau déplié passe
  par-dessus le bandeau) ; batterie en haut et vitesse en bas, côté carte ; fond de carte et boussole en haut à
  droite, voix et aperçu en bas à droite ; la voiture est centrée dans la partie libre de la carte.

En portrait rien ne change. Bascule en direct quand on tourne l'écran.

**Fiche d'une borne en portrait** : deux positions (`twoPos`, gestes communs avec le tiroir batterie). Basse à l'ouverture,
jusqu'au bouton « Itinéraire » ; haute : prises, bornes proches, réseau. Glisser ou toucher la poignée.

Repris d'ABRP (maquette « Idées ABRP ») :

- **Options du trajet** et **fiche d'une borne** : second panneau, à droite (paysage) ; le panneau de gauche reste
  affiché. Options : éviter (péages, autoroutes, ferries, frontières) en interrupteurs ; **Affichage en conduite**
  (`ve:drv`) : limite de vitesse, vitesse GPS, disponibilité des bornes (sans elle, bornes grises partout),
  prix des péages sur le tracé (bulles de la carte, trajet calculé et guidage).
- **Trajet planifié en paysage** : variantes en pastilles (« 4 h 52 · sans péage »), résumé avec temps de route,
  étapes et énergie (≈ kWh, mode Électrique), frise des arrêts toujours visible. Sur la carte (mode Électrique) :
  bulles batterie au départ / à l'arrivée et durée de chaque recharge.
- **Tableau du trajet** (bouton tableau, paysage) : une ligne par étape et par recharge — arrivée, batterie à
  l'arrivée et au départ, durée de recharge, distance, temps de conduite, péages estimés du tronçon.
- **Variantes** : chaque variante liste ses recharges et la batterie à l'arrivée.
- **Fiche d'une recharge** : batterie à l'arrivée et préréglages Prévu / 5 / 10 / 15 % (on ajuste la recharge
  précédente ; sans recharge avant, l'arrivée dépend de la batterie au départ), recharge Prévue (niveau du
  planificateur) ou Manuelle (curseur), pause en plus de la recharge (heures suivantes décalées).
- **Bornes du trajet** : filtre « Libres seulement » ; toucher une borne ouvre sa fiche à droite.
- **Fiche borne** : « Y aller » et « Ajouter au trajet », prises (type, points, kW), 24 h/24 et carte bancaire,
  heure de la disponibilité, bornes à proximité, réseau Préférer / Neutre / Éviter (`ve:netPref`) et « Ne jamais
  proposer cette borne » (`ve:chBan`), pris en compte par « Ajouter les recharges ».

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
- `details/X_Y.json` : nom du lieu, adresse, prises (type, nombre de points, kW max), ouvert 24 h/24, carte bancaire
  (colonnes `prise_type_*`, `horaires`, `paiement_cb` de la base IRVE), **par tuile de 0,5°** (≈ 50 km ;
  X = floor(lon × 2), Y = floor(lat × 2), colonne `i` = indice dans `stations.json`) : environ 340 tuiles,
  11 Ko en moyenne, 314 Ko pour Paris. `details.json` (toutes les stations, 3,4 Mo) reste publié en repli.
- Réseaux : un nom rare qui commence par un réseau connu y est rattaché
  (« 50five-S Agen, Av. … » → 50five) ; « AC 22 kW » et autres puissances → « Réseau inconnu ».
  Lancement manuel : onglet *Actions* → *Données IRVE* → *Run workflow*.
- L'appli lit sur `https://raw.githubusercontent.com/alexkiddos/LaWatture/data/` :
  `stations.json` au démarrage (~350 Ko compressé : position, puissance, points, réseaux),
  les tuiles `details/X_Y.json` des seules bornes affichées (liste, fiche, recharges du trajet ; `details.json` entier
  seulement si une tuile manque) et
  `status.json` toutes les 2 min (~120 Ko ; recalcul de la carte seulement s'il a changé). En local : `index.html?data=out/` après
  `python3 outils/irve_build.py --out out`. `?data=` n'accepte que le même site ou les branches de
  `alexkiddos/LaWatture` sur raw.githubusercontent.com (toute autre source est ignorée).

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

Moteur : GraphHopper de LaWatture (`api.lawatture.fr`) via `js/routage.js` (issu de LaWatture_beta, il évolue
désormais ici seul ; le détail `max_speed` — limitations de vitesse pour le guidage — y est demandé en plus).
Le **tracé estimé** ignore les options du trajet (péages, autoroutes, ferries) : profil voiture par
défaut, mode le plus rapide de GraphHopper, étapes et points de passage compris. Les options ne
servent qu'au calcul complet de « Planifier ».

- **Fiche « Destinations »** (façon ABRP) : ouverte par un résultat de recherche, Domicile / Travail
  ou les boutons Itinéraire. Départ : ma position si elle est en France, sinon le domicile.
  « + Ajouter une étape », « Inverser », « Planifier » (calcul complet avec les variantes, voir plus bas).
  Trois lieux ou plus : **poignée ⠿** sur chaque ligne, glisser pour changer l'ordre (la ligne suit le doigt, les autres
  se décalent) ; au lâcher, le trajet est recalculé (les points de passage ajoutés en glissant le tracé sont retirés).
  Échec du calcul : un second essai automatique, puis le message donne la cause (réponse du serveur, erreur de l'appli).
- **Tracé estimé** fin, bleu clair, avec son étiquette.
- **Repères** (comme ABRP) : même bulle blanche pour le départ (flèche bleue), les étapes (repère noir)
  et l'arrivée (drapeau noir).
- **Glisser le tracé** (comme ABRP) : un point blanc, accroché à la route la plus proche, suit le
  doigt et le tracé se redessine à travers lui ; appliqué au lâcher. Un point de passage se déplace
  de la même façon. **Cliquer un point de passage** le retire.
- **Repère sur la carte** (clic droit, appui long) : « + Ajouter au trajet » insère une étape au
  meilleur endroit. L'étape (goutte blanche à pictogramme noir, comme ABRP) se **déplace** en la faisant glisser, comme un point de
  passage : le tracé la suit, appliqué au lâcher, et la liste affiche sa nouvelle adresse.
  Le **départ** et l'**arrivée** se déplacent de la même façon (un seul tronçon recalculé) ; « Ma position » glissée
  devient l'adresse du point lâché.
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
  sans les options) est toujours l'une des 3 : avec « Éviter les péages » (désactivé par défaut) il peut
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
  est recalculé. Liste complète (pas de plafond par tronçon). Point kilométrique = projection exacte de la borne
  sur le tracé (repères tous les 250 m, puis projection sur les segments voisins), pas le point GraphHopper le plus
  proche : sur autoroute, ces points sont espacés de plusieurs km et faussaient l'ordre et le détour. Le bouton « Itinéraire » de la fiche station devient « Ajouter au trajet ».
- **Variantes** (liste) : chaque variante avec l'heure à chaque étape ; toucher = choisir.
- **Enregistrer** : trajet gardé dans le navigateur (`ve:plans`, 20 au plus), retrouvé dans la
  recherche. **Partager** : résumé + lien Google Maps. **Démarrer** : guidage dans l'appli (voir plus bas).
- Modifier une étape, un point de passage ou les options du trajet recalcule les variantes en
  gardant la variante choisie si elle existe encore. « Retour » revient à la fiche « Destinations ».

## Modes : Guidage, Électrique

Choisis sur l'accueil (carte sous les favoris, à la place du choix de véhicule d'ABRP) ou en tête des
« Options du trajet » ; gardé dans le navigateur (`ve:mode`). Première ouverture : **Guidage**.

| Mode | Ce qui change |
|---|---|
| **Guidage** | aucune notion électrique : bornes masquées sur la carte, pas de batterie, pas de bornes sur le trajet |
| **Électrique** | batterie prévue à chaque étape, à l'arrivée et à chaque borne de la liste « Bornes sur le trajet » ; alerte « Batterie vide vers le km N » avec **« Ajouter les recharges »** (arrêts proposés) et « Bornes » (choix à la main) ; les prévisions deviennent négatives (« −12 % », en rouge) quand l'autonomie ne suffit pas |

L'ancien mode « Planificateur » (recharges recalculées pendant le guidage) est supprimé : `ve:mode = plan` devient Électrique.

- **Profils véhicule** (`ve:cars`, comme l'ancienne LaWatture) : un bouton par voiture, « Nouveau » (copie du profil affiché),
  nom modifiable, suppression en deux appuis (un profil au moins). Chaque profil : batterie utile (kWh), courbe de recharge
  et le tableau **« Real Energy Consumption »** d'[EV Database](https://ev-database.org/) (Wh/km) : ville,
  autoroute (110 km/h), mixte, par temps froid (−10 °C, chauffage) et doux (23 °C, sans clim). Demandé au premier
  passage en mode VE ; l'ancien réglage unique (`ve:car`, kWh/100 km) devient le premier profil.
  Batterie au départ : fiche « Avant de partir » et fiche Véhicule (`ve:navSoc`, même réglage que la pastille batterie du guidage).
- **Avant de partir** (mode VE) : sur l'accueil (et dans les options), une seule ligne résume le véhicule actif,
  la batterie au départ, la température et la conso de référence ; une pastille orange signale que les valeurs du jour
  ne sont pas encore confirmées. Elle ouvre la fiche « Avant de partir », qui regroupe tout : choix du véhicule
  (puces, « + » nouveau profil), **batterie au départ** (`ve:navSoc`), **température** (`ve:temp`), **conso de
  référence** (même réglage que la fiche Véhicule), conso mixte et autonomie qui en découlent, « Confirmer », et
  « Modifier le profil » (fiche Véhicule : tableau EV Database, courbe ; on revient à la fiche en validant).
  Pas de fenêtre au démarrage : lancer un itinéraire sans confirmation (recherche, favori, trajet enregistré,
  « Planifier ») ouvre d'abord la fiche, avec « Confirmer et tracer ». Confirmation gardée pour la session, par
  véhicule ; redemandée au retour dans l'appli après plus d'une heure en arrière-plan.
  **Température pré-remplie par la météo** ([Open-Meteo](https://open-meteo.com/), sans clé) à ma position, sinon au
  centre de la carte, à l'ouverture de la fiche tant que ce n'est pas confirmé (gardée 30 min au même endroit) ;
  « météo actuelle · 21:35 » sous la valeur, un réglage à la main (− / +) l'emporte.
- **Conso de référence calibrée** (comme ABRP) : Wh/km à 110 km/h par temps doux, au départ la ligne « Highway - Mild
  Weather » d'EV Database ; tout le tableau est multiplié par le rapport référence / valeur EV Database. Pendant le
  guidage, chaque saisie manuelle du % (4 s après le dernier réglage) compare les % consommés depuis le repère précédent
  (départ ou saisie précédente ; pas après une recharge supposée) aux % prévus : mesure retenue à partir de 20 km et 5 %,
  rapport entre 0,5 et 2 ; cumul pondéré par l'énergie avec un a priori de 20 kWh, oubli progressif au-delà de 100 kWh
  (`cal` du profil). Message « Conso de référence : 163 → 171 Wh/km », prévisions et recharges recalculées. Réglable à
  la main (− / +) et « Revenir à la valeur EV Database » dans la fiche Véhicule.
- **Courbe de recharge** (profil, `curve`) : puissance acceptée tous les 10 % (0 à 100 %), relevée sur la courbe
  [EVKX](https://evkx.net/) ; nuage de points à glisser (ou point touché puis − / +), puissances moyennes 10–80 %, 10–100 %,
  0–100 % (énergie / temps, comme EVKX) pour comparer. Durée de charge : par tranche de 1 %, la plus faible de la borne et
  de la courbe, + 3 min. Les anciens profils (puissance max seule) reçoivent une courbe type.
- **Péages** (trajet calculé) : portions payantes du tracé choisi (`details.toll` de GraphHopper, trous de moins de 3 km
  comblés) dessinées avec un contour orange sous le trait bleu, une bulle de prix par portion (≥ 3 km), posée au **début** de la
  portion payante et masquable (Options du trajet, « Prix des péages sur le tracé »). Prix **estimé**
  d'après `synthese_par_route.csv` (repris de LaWatture_beta, voiture classe 1), route par route (`details.street_ref`) :
  tarif **linéaire** = km × `cout_km` ; tarif **forfait** (tunnels du Mont-Blanc et du Fréjus, viaduc de Millau, ponts de
  Normandie et de Tancarville, A14…) = `cout_total`, compté une fois par passage continu sur la route. Route absente du
  fichier : 0,105 €/km (`TOLL_DEF`). Affiché « ≈ », arrondi à l'euro supérieur. Carte du trajet : « Péages ≈ 37 € ».
  Fiche dépliée : bloc « Péages » (total, barre de la part payante, une ligne par portion avec autoroute ou ouvrage,
  entrée → sortie par géocodage inverse, km et prix) ; toucher une portion ou sa bulle la met en avant et cadre la carte
  dessus. Frise : « dont N km à péage » par tronçon. Le fichier est mis en cache par le service worker (hors ligne).
- **Consommation selon la vitesse** : pour la **température extérieure** réglée dans la fiche Véhicule (`ve:temp`),
  valeurs interpolées entre froid et doux ; puis Wh/km(v) = A + B·v², courbe qui passe par la valeur ville à 35 km/h
  et la valeur autoroute à 110 km/h (sous 35 km/h : valeur ville ; au-delà de 110 : la part aérodynamique continue de
  croître). Vitesse de chaque tronçon = durées GraphHopper, plafonnées par la **vitesse maximale** des options
  (Libre / 120 / 110 / 100 / 90, `ve:plan.vmax`, aussi envoyée au routage : itinéraire et heures en tiennent compte).
  Sans durée : valeur mixte ; détours vers les bornes comptés à 50 km/h. Mêmes calculs pour les recharges proposées, la liste
  des bornes et le guidage (batterie actuelle = dernier niveau réglé − conso des tronçons parcourus).
- **« Ajouter les recharges »** (fin du choix de l'itinéraire, dans l'alerte batterie du trajet calculé) : une fois, sur la
  variante choisie, roule tant que la batterie suffit, sinon choisit parmi les bornes rapides (≥ 50 kW, filtres de
  réseaux respectés) à moins de 3 km du tracé et atteignables avec 10 % la plus lointaine, en favorisant 150 kW et plus et
  les bornes libres ; charge ce qu'il faut pour la suite + 3 %, plafonné selon « Recharges proposées » des options
  (Optimal 80 %, Moins 90 %, Minimum 100 %) ; « Charge à l'arrivée » est le niveau visé à destination. Les bornes déjà
  choisies sont gardées. Les bornes proposées deviennent des recharges ordinaires (détours en trace secondaire, niveau
  visé gardé, `rt.chSoc`) : rien n'est recalculé ensuite, ni avant ni pendant le guidage.
- **Recharge dans le trajet planifié** : carte verte dans la frise (heures, % à l'arrivée → % au départ, durée, détour),
  repère éclair vert sur la carte ; la toucher : niveau visé au départ réglable (− / + par 5 %, 20 à 100 %), « Choisir une
  autre borne » (liste des bornes du trajet triée par distance à la recharge ; « + » la remplace en gardant le niveau visé,
  fermer la liste la garde) ou « Retirer ». Même fiche pendant le guidage. Dans la frise, le tronçon est coupé à chaque
  recharge (temps et distance avant / après). Les bornes sont gardées d'une variante à l'autre et dans les trajets
  enregistrés (avec leur niveau visé).

### Recharges en détour (trace secondaire)

Ajouter une borne ne modifie jamais la trace principale : un détour est calculé à part (1 requête : point du tracé
~4 km avant → borne → point ~4 km après, avec les caps pour éviter les demi-tours), réduit à la portion qui quitte
vraiment le tracé (sortie calée sur la manœuvre « serrez à droite… »). Il est dessiné en **trace secondaire** (vert,
pointillé, liseré blanc). Le guidage suit le tracé recomposé (principal → détour → principal) avec les consignes du
détour ; ajouter une borne pendant le guidage ne recalcule rien d'autre, en retirer une ne fait aucune requête.
Pendant le guidage, le détour change d'aspect : voir « Arrêt recharge » dans la section Guidage.
Sortir du tracé ne recalcule rien : voir « Hors du tracé » dans la section Guidage.
La projection GPS tient compte du cap : un aller-retour dans la même rue (borne en impasse) n'est pas pris pour un
contresens.

### Fond de carte pendant le guidage

Bouton « calques » en haut à droite, sous le bandeau de manœuvre (panneau ouvert dessous) : Standard / Carto / Liberty et thème Auto / Jour / Nuit, sans quitter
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
  sauter la flèche). Comme dans l'ancienne LaWatture (`roadbook.html`, branche `ancien-main`) : à chaque image, la flèche avance le long du tracé à la
  vitesse mesurée et se corrige en douceur vers la position prédite (pas de retard, jamais de recul ; raccord de
  0,4 s en revenant sur le tracé). Cap de la flèche : celui de la route sous elle, arrondi au passage des virages ;
  la caméra vise un point 100 à 250 m devant et anticipe les virages.
- **Partie parcourue** : elle disparaît. Pendant le guidage, la trace principale est dessinée en tronçons de 10 km :
  tronçons passés masqués, tronçon en cours coupé exactement sous la flèche par un dégradé transparent → bleu
  (`line-gradient`), sans renvoyer de géométrie à chaque image. Coupure calée sur la trace principale (aussi après une
  sortie manquée ou un détour retiré) ; sortie vers une borne prise : la portion contournée par le détour disparaît.
  Détour vert en cours (vers la borne, puis retour) : coupé de la même façon sous la flèche, à chaque image (source
  `nav-det` avec `lineMetrics`, envoyée une fois par étape du détour).
- **Bandeau** (comme ABRP, bleu nuit) : pictogramme de la manœuvre (n° de sortie au rond-point), distance,
  cartouche de route (A/N rouge, D jaune, E vert) et nom de la rue ; la consigne suivante glisse à sa place.
  Bande « Puis ↰ » en bas du bandeau si deux manœuvres se suivent de près. Sous le bandeau : pastille batterie
  (toucher : tiroir à deux positions, glisser ou toucher la poignée ; basse à l'ouverture : réglage de la batterie et prochaine borne dessous ;
  haute, « Bornes à venir » : réglage de la batterie et 6 prochaines bornes rapides)
  et « Signal GPS faible » (plus de position depuis 6 s ou précision > 40 m).
- **Vitesse** : bulle ronde en bas à gauche, juste au-dessus du panneau, avec le panneau de limitation en
  surimpression quand le serveur la donne ; la bulle passe en rouge au-delà de la limite + 2 km/h.
- **Annonces vocales** (synthèse vocale du navigateur, voix française) : à ~2 km / 1 km / 500 m selon la vitesse,
  puis ~15 s avant, puis au moment de tourner ; enchaînées (« …, puis tournez à gauche ») si la suivante est proche.
  Bouton haut-parleur : Tout → Alertes (recalcul, étapes, arrivée) → Muet (`ve:navVoice`).
- **Caméra** : suit la voiture, zoom selon la vitesse (plus près avant une manœuvre). Deux suivis, au choix par la
  **boussole** (sous le bouton calques ; aiguille au nord réel, choix gardé dans `ve:navOrient`) : **3D** (badge
  bleu) carte dans le sens de la marche et inclinée, voiture en bas ; **2D** (badge noir / blanc) nord en haut, à
  plat, voiture un peu sous le milieu. Passage de l'un à l'autre en douceur. Glisser, pincer ou la molette
  libèrent la carte en suivi 2D (en 3D elle reste calée sur la voiture) : « Recentrer », retour seul au suivi 10 s après le dernier geste.
- **Aperçus** (nord en haut) : bouton en bas à droite, suivi → **jusqu'à la prochaine étape** (icône repère) →
  **trajet complet** → suivi (sans étape intermédiaire : suivi ↔ trajet complet) ; bleu pendant un aperçu. Le panneau
  du bas suit : prochain arrêt en suivi et en aperçu de l'étape, arrivée (temps, heure, distance, batterie) en
  aperçu du trajet complet. Raccourcis : toucher le prochain arrêt du panneau = aperçu jusqu'à lui ; toucher
  l'arrivée (panneau déplié) = trajet complet. Retour seul au suivi après 15 s sans geste, ou en roulant quand une
  manœuvre arrive à moins de 500 m. La boussole, pendant un aperçu, reprend le suivi.
- **Panneau du bas** (comme ABRP) : temps jusqu'au prochain arrêt en gros, heure et distance, prochain arrêt.
  Déplié (toucher ou glisser la poignée) : prochain arrêt (bouton « passer »), « N arrêts de plus », arrivée ;
  Ajouter un arrêt (bornes sur le trajet ou recherche d'un lieu), Partager mon arrivée, Options du trajet, **Fin**.
  Feuille « Arrêts » : heures et tronçons entre les arrêts, retirer une étape.
- **Prévisions cohérentes** : toute modification en route (recharge ajoutée, retirée, remplacée ou niveau visé changé, étape,
  options, niveau de batterie, retour au tracé) passe par `navRefresh`, qui redessine ensemble bandeau, pastille, panneau
  replié et déplié, fiches ouvertes et liste des bornes. Même calcul partout (`navWalk` aux arrêts, `socAt` ailleurs) :
  recharges prévues avant le point comprises, sauf dans la liste « Remplacer la recharge », aussi avant le départ (batterie sans la recharge à
  remplacer, ni son détour) ; heure d'arrivée (panneau, « Partager mon arrivée ») avec le temps de charge.
- **Aucun recalcul automatique.** **Hors du tracé** (3 positions au-delà de ~30 m) ou **à contresens** (4 positions) :
  annonce vocale, bandeau gris « Hors du tracé · Tracé à 270 m · revenir sur la trace principale ? » avec **« Revenir »**
  et « Non » (« Non » : seul « Revenir » reste proposé, jusqu'au retour sur le tracé)
  (consignes et limitation de vitesse suspendues). Revenu seul sur le tracé : le bandeau disparaît.
  Le bouton calcule un seul trajet de retour (1 requête), de la position avec le cap vers un point de la trace
  principale ~1 km plus loin, rejoint dans le bon sens, jamais au milieu d'un détour de recharge à venir ni au-delà
  de la prochaine étape ; il est dessiné en **trait plein vert**, effacé derrière la flèche comme le retour après une
  borne, et disparaît une fois la trace principale rejointe (sa consigne « Arrivée » au raccord n'est pas affichée). La trace principale et les recharges ne changent pas.
- **Recalcul complet seulement sur demande** : étape ajoutée par recherche, étape retirée, options du trajet changées
  (bandeau « Recalcul de l'itinéraire… », depuis la position, avec le cap). Les bornes restantes sont alors des étapes
  de la nouvelle trace principale.
- **Détour de recharge commencé** (on roule sur le détour) : figé, ne peut plus être retiré.
- **Ajouter un arrêt pendant le guidage** (« + », recherche, repère sur la carte) : choix **« En détour »** (sortie vers
  l'arrêt puis retour sur la trace actuelle, comme une recharge : pointillé vert, trait plein une fois la sortie prise,
  retour en vert plein après l'arrêt ; trace principale inchangée ; sortie manquée : arrêt retiré, avec un message) ou
  **« Modifier la trace principale »** (nouveau tracé depuis la position, qui passe par l'arrêt).
- **Arrêt recharge** (modes VE) : avant la sortie, le détour est en pointillé vert. Sortie prise (sur le détour et à
  plus de 40 m de la trace principale) : **trait plein vert jusqu'à la borne**, la partie retour est masquée.
  **À la borne** (étape atteinte) : la zone de manœuvre devient verte, **« Recharge jusqu'à X % pour atteindre … »**
  (consommation jusqu'à l'arrêt suivant + réserve : 10 % avant une recharge, « Charge à l'arrivée » avant l'arrivée,
  + 3 %), avec le bouton **« Je repars »** ; la fiche batterie s'ouvre (« Batterie à la borne ») pour saisir le niveau
  actuel, à mettre à jour pendant la charge (saisie utile au calibrage de la conso) : à chaque saisie, le % prévu à
  l'arrêt suivant (panneau du bas, fiche) est recalculé, et dès que le niveau suffit le bandeau devient **« Recharge
  suffisante · 32 % prévus à … »**. Ni annonces
  ni « Hors du tracé » pendant l'arrêt (manœuvres de parking). **« Je repars »** : batterie comptée au niveau visé
  (au moins le niveau saisi), fiche « Batterie au départ » pour l'ajuster, **retour vers la trace principale en trait
  plein vert** ; il disparaît une fois la trace principale rejointe. Départ aussi reconnu sans le bouton (plus de
  250 m de la borne en roulant), avec un message.
- **Sortie vers une borne manquée** (modes VE) : on continue sur la trace principale après la sortie du prochain détour.
  Reconnu dès la 1re ou 2e position (pas de « Hors du tracé ») : le détour est retiré, le guidage continue sur la trace
  principale sans recalcul. Batterie suffisante pour l'arrêt suivant (réserve de 10 % avant une recharge, « Charge à
  l'arrivée » avant l'arrivée) : simple message « Recharge … retirée ». Sinon, la zone de manœuvre (orange) affiche
  **« Sortie manquée · −18 % prévus à … : choisir une autre borne ? »** avec la manœuvre suivante en petit, et deux
  boutons : **« Choisir »** ouvre la liste des bornes à venir (à 450 m au moins, les plus proches d'abord) ; la borne
  touchée remplace l'ancienne comme arrêt de recharge (même niveau visé). **« Non »** : on continue ; la batterie prévue
  aux arrêts suivants tient compte de la recharge en moins (négative, en rouge, si l'autonomie ne suffit pas).
- **Batterie** (modes VE, comme ABRP) : pastille du niveau actuel sous le bandeau ; la toucher ouvre « Batterie du véhicule »
  (−, barre verte à glisser, +). Panneau replié : prochain arrêt avec la batterie prévue à son arrivée (et le niveau
  visé pour une recharge) ; déplié : « N arrêts », arrivée (heure avec les temps de charge, batterie prévue), même barre.
  Consommation : profil du véhicule actif, selon la vitesse de chaque tronçon parcouru (voir « Modes ») ; dernier niveau réglé gardé (`ve:navSoc`).
- **Consigne suivante** : si la manœuvre d'après est à moins de 150 m, bande « Puis ↰ rue … à 80 m » en bas du bandeau.
- **Étapes** : « Étape atteinte » à 30 m ; **arrivée** : bandeau vert, « Terminer ». Écran maintenu allumé (`wakeLock`).
- **Quitter l'appli pendant un guidage** : une appli web en arrière-plan ne reçoit plus le GPS (ni voix ni alerte).
  Le guidage est **sauvegardé** (toutes les 15 s, à chaque mise en arrière-plan et aux moments clés : position, étapes
  restantes, recharges et niveau visé, batterie, arrêt en cours ; `ve:navSave`). **Retour après plus d'une minute** :
  les kilomètres roulés sans l'appli sont comptés dans la batterie et la fiche batterie s'ouvre ; une borne dépassée
  pendant l'absence n'est pas prise pour une arrivée : la zone de manœuvre demande **« avez-vous rechargé ? »** (Oui :
  batterie au niveau visé, à ajuster ; Non : batterie estimée, autre borne proposée si elle ne suffit pas). **Onglet
  fermé par le navigateur / page rechargée** (moins de 12 h) : fiche « Guidage interrompu », **« Reprendre le
  guidage »** recalcule le trajet depuis la position actuelle vers les étapes restantes et relance le guidage (à une
  borne : bandeau de recharge et « Je repars » rétablis) ; « Abandonner » efface la sauvegarde.
- **Carte perdue** (mobile : mémoire graphique reprise par le système, carte vide et figée) : si le contexte WebGL ne
  revient pas au bout de 3 s (2 s au retour dans l'appli), la page est rechargée ; le trajet en cours (lieux, recharges,
  confirmation « Avant de partir ») est rouvert, message « Carte relancée : trajet restauré » ; pendant un guidage, le
  guidage est repris directement (« Carte relancée : guidage repris »).
- **Simulation** : `index.html?sim=1` (ou `?sim=4`, 4 fois plus vite) fait rouler une voiture le long du tracé.
  À une borne de recharge, la voiture attend « Je repars » (pastille « Pause : à la borne »). `&manque` (ex.
  `?sim=auto&manque`) : la voiture reste sur la trace principale et ne prend pas les sorties vers les bornes (test de
  la sortie manquée). Pendant le guidage, **toucher la pastille « Simulation »** ouvre la fiche Simulation : vitesse
  ×1, ×2, ×5, ×10, Auto ×20, Auto ×40, et « Mettre en pause » / « Reprendre ».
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
| `js/routage.js` | recherche et calcul d'itinéraires GraphHopper |
| `js/guidage.js` | guidage : projection GPS sur le tracé, consignes, annonces vocales, recalcul, simulation |
| `styles/day.json` / `styles/night.json` | styles jour / nuit |
| `styles/day-carto.json` / `styles/night-carto.json` | variante : tracé coloré des routes d'[openstreetmap-carto-de](https://github.com/giggls/openstreetmap-carto-de) (autoroutes orange à bande centrale jaune, voies rapides roses à bande blanche, nationales roses, D pêche/jaune, rues blanches, chemins colorés) |
| `styles/shields*.json/png` | sprite des cartouches de routes (rouge A/N, jaune D, vert E) |
| `styles/outils/build_styles.py` | génère les deux styles (palettes dans `PALETTES`) |
| `styles/outils/make_shields.py` | génère le sprite des cartouches |
| `outils/irve_build.py` | construit les fichiers de bornes depuis la Base nationale IRVE |
| `.github/workflows/irve.yml` | lance `irve_build.py` toutes les 10 min, publie sur la branche `data` |

Les styles chargent les cartouches depuis ce dépôt :
`https://raw.githubusercontent.com/alexkiddos/LaWatture/main/styles/shields`

## Régénérer

```bash
cd styles
python3 outils/make_shields.py                        # sprite des cartouches
python3 outils/build_styles.py                        # styles, cartouches chargées depuis GitHub
python3 outils/build_styles.py ./styles/shields       # styles, cartouches en chemin relatif (si hébergés avec l'appli)
```

## Tester dans Maputnik

https://maplibre.org/maputnik/ → **Open** → glisser `styles/day.json`, `styles/night.json`, `styles/day-carto.json` ou `styles/night-carto.json`.

Ou coller dans le champ **Style URL** : `https://raw.githubusercontent.com/alexkiddos/LaWatture/main/styles/<fichier>.json`

L'ancienne application qui était dans ce dépôt est conservée dans la branche `ancien-main`.

## Application installable (PWA)

L'appli s'installe comme une application (Android, Chrome/Edge sur ordinateur : menu ☰ → « Installer
l'application » ; iPhone/iPad : Partager → « Sur l'écran d'accueil »). Elle s'ouvre alors en plein écran.

- `manifest.webmanifest` : nom, icônes (`assets/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`
  pour les icônes découpées d'Android, `apple-touch-icon.png` pour iOS), raccourci « Bornes autour de moi »
  (`?vue=bornes`).
  `theme_color` = fond des tuiles en thème sombre (`--sheet`, `#1d1f1f`) : Android en colore la barre de navigation du bas
  (une seule valeur, aussi en thème clair) ; `background_color` (bleu) = écran de lancement, comme `#splash`.
- `sw.js` (service worker) : démarrage plus rapide et usage hors ligne.
  - appli (HTML, JS, styles) : **réseau d'abord** (délai 2,5 s) puis cache — une mise à jour poussée est prise
    au prochain chargement, rien à incrémenter dans `sw.js` ;
  - MapLibre (version figée), polices, tuiles / glyphes / sprites OpenFreeMap (URL versionnées) : **cache
    d'abord** ; tuiles plafonnées à 2 500 (les plus anciennes partent d'abord) ;
  - `stations.json` / `details.json` / `details/X_Y.json` : servis **tout de suite depuis le cache** puis rafraîchis en arrière-plan ;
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

## Développement : lint, tests et prévisualisation

Le code de l'appli est dans `js/app.js` (et `js/routage.js`, `js/guidage.js`), les styles dans `styles/app.css` ;
`index.html` ne garde que la structure de la page. Toujours pas d'étape de build : GitHub Pages sert les fichiers tels quels.

```sh
npm install
npm run lint      # ESLint : erreurs réelles seulement (variables non définies, doublons…)
npm test          # tests de fumée Playwright (sert le dépôt sur http://localhost:8765)
```

Le workflow `.github/workflows/tests.yml` lance les deux à chaque push hors `main` et à chaque pull request.

**Tester une branche avant la mise en ligne** : `https://raw.githack.com/alexkiddos/LaWatture/<branche>/index.html`
(données réelles, autre domaine que le site : favoris et réglages séparés de la production). Fusionner dans `main` met en ligne.
