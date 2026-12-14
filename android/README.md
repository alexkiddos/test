# LaWatture pour Android Auto

Application Android (Kotlin) avec deux écrans dans la voiture : l'écran central et le **combiné derrière le volant**.
Sur le téléphone, elle affiche le site complet ; les favoris, trajets enregistrés, options et véhicule qu'on y règle
sont repris dans la voiture.

## Combiné : ce que la voiture affiche

Deux sorties sont alimentées en même temps ; la voiture utilise celle qu'elle sait gérer.

| Combiné | Affichage | Fourni par |
|---|---|---|
| accepte une carte d'Android Auto | carte de nuit, tracé et voiture | `SessionCombine`, catégorie `FEATURE_CLUSTER` |
| n'accepte que les manœuvres | flèche, distance, route, sortie de rond-point | `Trajet` → `NavigationManager.updateTrip` |
| ne reçoit rien d'Android Auto | rien | limite du véhicule |

Règle Google NF-9 : le combiné ne montre que la carte et le tracé. La bulle de vitesse n'apparaît donc que sur
l'écran central. La voiture décide seule quand le combiné affiche la carte.

## Arrêts et recharges

Bouton liste, avant le départ et pendant le guidage : heure, batterie à l'arrivée et au départ, durée de chaque recharge.
« Batterie actuelle » se règle au même endroit. « Ajouter une recharge » propose les bornes rapides du trajet, avec
distance restante, détour estimé, batterie à l'arrivée et disponibilité ; toucher un arrêt permet de changer le niveau visé (± 5 %)
ou de le retirer. Le trajet est alors recalculé ; changer le niveau visé ne demande aucun calcul d'itinéraire.

## Filtres et réseaux

Les filtres du téléphone (puissance, nombre de points, réseaux) s'appliquent aux listes et à la carte. Sans filtre de
puissance, seules les bornes d'au moins 50 kW sont montrées. Sur le trajet, les réseaux « Éviter » ne sont pas proposés
et les « Préférer » passent devant (★). Le bouton filtre permet de choisir une sélection « Mes réseaux » ou aucun filtre.
Le regroupement des réseaux est celui de `js/app.js`, comparé par `PariteTest`.

Android Auto accepte cinq écrans au plus par tâche, et pas de liste en cinquième : voir `placePourListe` dans `Ecrans.kt`.

## Affichage de la carte

L'écran « Affichage » de l'accueil choisit le fond (Standard, Carto, Liberty), le mode (Auto, Jour, Nuit) et l'affichage
des bornes. Sans réglage dans la voiture, celui du téléphone s'applique. Les bornes rapides apparaissent le long du tracé
(3 km au plus), sinon autour de la voiture, sur l'écran central seulement. Le combiné reste toujours en version nuit.

## Installer

1. **Compiler** : pousser ce dossier sur GitHub ; l'action *Android* produit `LaWatture-essai-apk`.
   En local : Android Studio, dossier `android/`, ou `./gradlew assembleDebug`.
2. **Essayer sans voiture** : installer l'APK, activer le mode développeur d'Android Auto et « Sources inconnues »,
   puis lancer le Desktop Head Unit avec un combiné :

   ```ini
   [general]
   instrumentcluster = true

   [display:cluster]
   displaytype = cluster
   ```

   `./desktop-head-unit -c config/default.ini -c combine.ini`
3. **Dans la voiture** : Android Auto refuse les applis de navigation installées hors du Play Store, même avec
   « Sources inconnues ». Il faut un compte Google Play Console et une piste de **test interne**.
   Dans la Console : *Tester et publier → Paramètres avancés → Facteurs de forme*, ajouter **Android Auto**.
   Pour obtenir le `.aab` signé, créer une clé puis ajouter quatre secrets au dépôt :
   `LW_KEYSTORE_BASE64`, `LW_KEYSTORE_PASSWORD`, `LW_KEY_ALIAS`, `LW_KEY_PASSWORD`.

   ```sh
   keytool -genkeypair -v -keystore envoi.jks -alias lawatture -keyalg RSA -keysize 2048 -validity 10000
   base64 -w0 envoi.jks      # valeur de LW_KEYSTORE_BASE64
   ```

   Ne jamais déposer `envoi.jks` dans le dépôt.

## Organisation

| Fichier | Rôle |
|---|---|
| `coeur/Trace.kt`, `Guidage.kt` | portage de `js/guidage.js` : projection, consignes, annonces |
| `coeur/Energie.kt`, `Bornes.kt`, `Api.kt`, `Reglages.kt` | batterie, bornes, serveurs, réglages `ve:*` |
| `Moteur.kt` | guidage en cours, partagé par les deux écrans |
| `Trajet.kt` | manœuvres envoyées à l'ordinateur de bord |
| `voiture/Sessions.kt`, `Ecrans.kt` | écrans central et combiné |
| `voiture/EcranCarte.kt`, `assets/auto/carte.*` | carte dessinée avec les styles et MapLibre du site |

Le guidage est en Kotlin et non dans une page web, car il doit continuer (voix, combiné) quand la carte n'est plus
affichée. Pour éviter que les deux moteurs divergent, `outils/parite.mjs` enregistre les réponses de `js/guidage.js`
et `PariteTest` exige les mêmes du moteur Kotlin, à chaque compilation.

## Différences avec le site

- Une borne ajoutée pendant le guidage devient une étape du trajet, recalculé en entier ; pas de détour en pointillé.
- Pas d'ajout automatique des recharges, de prix des péages ni de calibrage de la consommation : à préparer sur le téléphone.
- Un guidage interrompu par l'arrêt de l'application n'est pas repris.
