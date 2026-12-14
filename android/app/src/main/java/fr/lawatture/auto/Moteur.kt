package fr.lawatture.auto

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.location.LocationRequest
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.core.content.ContextCompat
import fr.lawatture.auto.coeur.*
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min

/**
 * Le cœur de l'application en voiture : un seul exemplaire, quel que soit le nombre d'écrans. L'écran central et le
 * combiné sont deux « sessions » indépendantes pour Android Auto, et le combiné peut se retrouver seul (le conducteur
 * a ouvert une autre appli au centre) : aucun écran ne possède donc le guidage.
 *
 * Tout se passe sur le fil principal, sauf les requêtes ([fond]).
 */
@SuppressLint("StaticFieldLeak")                    // contexte de l'application, pas d'une activité
object Moteur {
    interface Ecouteur {
        /** Nouvel état à afficher (position, consigne, message). */
        fun etatChange() {}
        fun position(f: Position) {}
        /** Autre tracé suivi, variantes ou bornes : la carte doit tout redessiner. */
        fun carteChange() {}
        fun evenement(type: String, arret: Arret?) {}
        /** Fond de carte ou mode jour / nuit. */
        fun styleChange() {}
        /** Bornes semées sur la carte. */
        fun bornesChange() {}
    }

    private lateinit var ctx: Context
    private lateinit var prefs: SharedPreferences
    private val main = Handler(Looper.getMainLooper())
    private val executeur = Executors.newFixedThreadPool(3)
    private val ecouteurs = LinkedHashSet<Ecouteur>()
    val api = Api()
    lateinit var reglages: Reglages; private set
    lateinit var voix: Voix; private set

    var guidage: Guidage? = null; private set
    var etat: Etat? = null; private set
    var derniere: Position? = null; private set
    var variantes: List<Variante> = emptyList(); private set
    var choisie = 0; private set
    var arretsApercu: List<Arret> = emptyList(); private set
    var bornesAffichees: List<Borne> = emptyList(); private set
    var calcul = false; private set
    /** Vrai quand la carte centrale montre tout le trajet restant. */
    var apercu = false; private set

    fun init(context: Context) {
        if (::ctx.isInitialized) return
        ctx = context.applicationContext
        prefs = ctx.getSharedPreferences("lawatture", Context.MODE_PRIVATE)
        reglages = Reglages(prefs.getString(CLE_WEB, null))
        voix = Voix(ctx); voix.mode = prefs.getString("voix", null) ?: reglages.voix
    }
    fun abonner(e: Ecouteur) { ecouteurs += e }
    fun desabonner(e: Ecouteur) { ecouteurs -= e }
    private fun prevenir(f: (Ecouteur) -> Unit) = ecouteurs.toList().forEach(f)
    private fun traceChange() { prevenir { it.carteChange() }; if (fondTrace !== traceFond()) actualiserFond() }

    /** Travail hors du fil principal ; le résultat revient sur le fil principal. */
    fun <T> fond(travail: () -> T, suite: (Result<T>) -> Unit) { executeur.execute { val r = runCatching(travail); main.post { suite(r) } } }

    /* ------------------------------ Réglages ------------------------------ */
    private const val CLE_WEB = "web"
    /** Réglages de l'appli web recopiés depuis le téléphone : favoris, trajets enregistrés, véhicule, options. */
    fun synchroniser(json: String) {
        if (json == prefs.getString(CLE_WEB, null)) return
        val avant = reglages.batterie; val voixAvant = reglages.voix; val themeAvant = reglages.theme; val fondAvant = reglages.fond; val filtreAvant = reglages.filtre
        prefs.edit().putString(CLE_WEB, json).apply(); reglages = Reglages(json)
        if (reglages.batterie != avant) prefs.edit().remove("batterie").apply()      // réglée sur le téléphone : elle l'emporte
        if (reglages.filtre != filtreAvant) prefs.edit().remove("filtre").apply()
        if (reglages.theme != themeAvant) prefs.edit().remove("theme").apply()
        if (reglages.fond != fondAvant) prefs.edit().remove("fond").apply()
        if (reglages.voix != voixAvant) { voix.mode = reglages.voix; prefs.edit().remove("voix").apply() }
        prevenir { it.styleChange(); it.etatChange() }; actualiserFond()
    }
    /** Affichage de la carte : réglé dans la voiture, sinon comme sur le téléphone. Changé sur le téléphone, c'est lui qui l'emporte. */
    var theme: String get() = prefs.getString("theme", null) ?: reglages.theme
        set(v) { prefs.edit().putString("theme", v).apply(); prevenir { it.styleChange() } }
    var fondCarte: String get() = prefs.getString("fond", null) ?: reglages.fond
        set(v) { prefs.edit().putString("fond", v).apply(); prevenir { it.styleChange() } }
    var bornesSurCarte: Boolean get() = prefs.getBoolean("bornes", true)
        set(v) { prefs.edit().putBoolean("bornes", v).apply(); actualiserFond() }
    /** Filtre de bornes : "" = celui du téléphone, "*" = aucun, sinon le nom d'une sélection « Mes réseaux ». */
    var choixFiltre: String get() = prefs.getString("filtre", null).orEmpty()
        set(v) { prefs.edit().putString("filtre", v).apply(); actualiserFond() }
    val filtre: FiltreBornes get() { val f = reglages.filtre; val c = choixFiltre
        return if (c == "*") FiltreBornes() else reglages.selections.find { it.nom == c }?.let { f.copy(reseaux = it.reseaux, exclure = it.exclure) } ?: f }
    fun voixSuivante(): String { voix.mode = when (voix.mode) { "tout" -> "alertes"; "alertes" -> "muet"; else -> "tout" }
        prefs.edit().putString("voix", voix.mode).apply(); prevenir { it.etatChange() }; return voix.mode }

    /* ------------------------------ Batterie ------------------------------ */
    // dernier niveau connu et énergie dépensée depuis (cumul sur le tracé en cours)
    private var energie: Energie? = null
    private var cumul = DoubleArray(0)
    private var socRef = -1.0
    private var sRef = 0.0
    /** Niveau saisi pendant la recharge : il remplace le niveau visé au moment de repartir. */
    private var regleeALaBorne = false
    /** Vrai quand la voiture donne elle-même son niveau. */
    var socVoiture = false; private set
    val soc: Double get() {
        val base = if (socRef >= 0) socRef else prefs.getFloat("batterie", -1f).let { if (it >= 0) it.toDouble() else reglages.batterie }
        val g = guidage ?: return base; val e = energie ?: return base
        return max(0.0, base - e.pctEntre(g.trace, cumul, sRef, g.s))
    }
    fun fixerBatterie(v: Double, voiture: Boolean = false) {
        if (socVoiture && !voiture) return
        if (!voiture && guidage?.aLaBorne != null) regleeALaBorne = true
        socVoiture = voiture; socRef = v.coerceIn(0.0, 100.0); sRef = guidage?.s ?: 0.0
        if (!voiture) prefs.edit().putFloat("batterie", socRef.toFloat()).apply()
        prevenir { it.etatChange() }
    }
    private var planCle: List<Any?> = emptyList()
    private var planGarde: Plan? = null
    /** Prévisions du guidage en cours, sinon de la variante choisie. Gardées tant que rien n'a changé. */
    val plan: Plan? get() {
        val g = guidage; val v = variantes.getOrNull(choisie)
        val cle = if (g != null) listOf(g, g.trace, g.trace.arrets, g.s, socRef, sRef, g.atteints, bornes) else listOf(v, arretsApercu, soc, reglages, bornes)
        if (cle == planCle) return planGarde
        planGarde = if (g != null) energie?.let { Plan(g.trace, cumul, it, g.s, soc, g.arretsRestants, ::kw) } else v?.let { planDe(it) }
        planCle = cle; return planGarde
    }
    fun planDe(v: Variante): Plan { val r = traceDe(v); val e = reglages.energie; return Plan(r, e.cumul(r), e, 0.0, soc, r.arrets, ::kw) }
    private fun kw(a: Arret) = if (a.kw > 0) a.kw else borneProche(a)?.kw ?: 0.0
    fun socA(d: Double, hors: Double = 0.0): Double = plan?.socA(d, hors) ?: soc
    /** Temps de charge des recharges qui restent, en secondes : compté dans l'heure d'arrivée, comme sur le site. */
    fun chargeRestante(): Double = if (reglages.electrique) plan?.charge ?: 0.0 else 0.0

    /* ------------------------------ Position ------------------------------ */
    private var ecoute: LocationListener? = null
    private var demandes = 0
    fun autorise() = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    /** Chaque session qui s'ouvre demande la position, et la rend en se fermant. */
    fun ouvrirPosition() { demandes++; ecouter() }
    fun fermerPosition() { demandes = max(0, demandes - 1); libererPosition() }
    @SuppressLint("MissingPermission")
    fun ecouter() {
        if (ecoute != null || demandes == 0 && guidage == null || !autorise()) return
        ServiceGuidage.demarrer(ctx)
        val lm = ctx.getSystemService(LocationManager::class.java) ?: return
        val source = if (Build.VERSION.SDK_INT >= 31 && lm.hasProvider(LocationManager.FUSED_PROVIDER)) LocationManager.FUSED_PROVIDER else LocationManager.GPS_PROVIDER
        val l = object : LocationListener {
            override fun onLocationChanged(l: Location) { if (simulation == null) recevoir(Position(l.longitude, l.latitude, if (l.hasAccuracy()) l.accuracy.toDouble() else 10.0,
                if (l.hasSpeed()) l.speed.toDouble() else null, if (l.hasBearing()) l.bearing.toDouble() else null, l.time)) }
            override fun onProviderEnabled(provider: String) {}
            override fun onProviderDisabled(provider: String) {}
            @Deprecated("Appelé seulement avant Android 10") override fun onStatusChanged(p: String?, s: Int, e: android.os.Bundle?) {}
        }
        ecoute = l
        runCatching {
            // haute précision demandée explicitement : le fournisseur fusionné se contente sinon d'une position approximative
            if (Build.VERSION.SDK_INT >= 31) lm.requestLocationUpdates(source, LocationRequest.Builder(1000L).setQuality(LocationRequest.QUALITY_HIGH_ACCURACY).build(), ContextCompat.getMainExecutor(ctx), l)
            else lm.requestLocationUpdates(source, 1000L, 0f, l, Looper.getMainLooper())
            lm.getLastKnownLocation(source)?.let(l::onLocationChanged) }.onFailure { ecoute = null }
    }
    private fun libererPosition() {
        if (demandes > 0 || guidage != null) return
        ecoute?.let { ctx.getSystemService(LocationManager::class.java)?.removeUpdates(it) }; ecoute = null
        ServiceGuidage.arreter(ctx)
    }
    private var recue = 0L
    val gpsFaible get() = guidage != null && SystemClock.elapsedRealtime() - recue > 6000 || (derniere?.precision ?: 0.0) > 40
    private fun recevoir(f: Position) {
        derniere = f; recue = SystemClock.elapsedRealtime()
        val g = guidage
        if (g != null) etat = g.position(f)
        prevenir { it.position(f) }
        if (fondPerime(f)) actualiserFond()
        if (g != null) prevenir { it.etatChange() }
    }

    /* ------------------------------- Trajet ------------------------------- */
    private var apercuN = 0
    private var passagesApercu: List<Demande> = emptyList()
    var erreurApercu: String? = null; private set
    /** Calcule les variantes depuis la position actuelle ; la fin est signalée par carteChange(). */
    fun preparer(arrets: List<Arret> = arretsApercu, passages: List<Demande> = passagesApercu) {
        val n = ++apercuN; erreurApercu = null; calcul = true; variantes = emptyList(); choisie = 0; bornesAffichees = emptyList()
        arretsApercu = arrets.mapIndexed { i, a -> a.copy(final = i == arrets.size - 1, ci = -1) }; passagesApercu = passages
        val ici = derniere
        if (ici == null) { calcul = false; erreurApercu = "Position inconnue : attendez le signal GPS."; prevenir { it.carteChange() }; return }
        val pts = listOf(Demande(ici.lon, ici.lat)) + Arrets.demandes(arrets, passages); val o = reglages.options
        prevenir { it.carteChange() }
        fond({ api.variantes(pts, o) }) { r ->
            if (n != apercuN) return@fond
            calcul = false; variantes = r.getOrNull().orEmpty(); erreurApercu = r.exceptionOrNull()?.let { it.message ?: "Calcul impossible" }
            traceChange()
        }
    }
    fun choisir(k: Int) { if (k in variantes.indices && k != choisie) { choisie = k; traceChange() } }
    fun oublierApercu() { apercuN++; calcul = false; variantes = emptyList(); arretsApercu = emptyList(); passagesApercu = emptyList(); erreurApercu = null; bornesAffichees = emptyList(); traceChange() }
    fun montrerBornes(b: List<Borne>) { bornesAffichees = b; prevenir { it.carteChange() } }
    /** Tracé d'une variante, arrêts recalés dessus : chacun au point le plus proche, dans l'ordre (utile avec des points de passage). */
    fun traceDe(v: Variante) = v.chemin.let { c -> Trace(Chemin(c.coords, c.distance, c.temps, c.consignes, emptyList(), c.details), arretsApercu) }

    fun demarrer() {
        val v = variantes.getOrNull(choisie) ?: return
        val s = soc
        val g = Guidage(traceDe(v), { t, a -> voix.dire(t, a) }, ::evenement)
        variantes = emptyList(); bornesAffichees = emptyList(); apercu = false
        guidage = g; suivre(g, s); etat = g.demarrer()
        ecouter(); Trajet.debut()
        traceChange(); prevenir { it.etatChange() }
        derniere?.let { if (simulation == null) etat = g.position(it) }
    }
    private fun suivre(g: Guidage, s: Double) { val e = reglages.energie; energie = e; cumul = e.cumul(g.trace); socRef = s; sRef = g.s }
    private fun evenement(type: String, a: Arret?) {
        if (type == "stop") regleeALaBorne = false
        if (type == "depart" && a != null && !socVoiture && !regleeALaBorne) { socRef = max(soc, a.socVise.toDouble()); sRef = guidage?.s ?: 0.0 }
        prevenir { it.evenement(type, a) }
    }
    fun arreter() {
        if (guidage == null) return
        val s = soc; simulation?.arreter(); simulation = null
        guidage = null; etat = null; energie = null; socRef = s; sRef = 0.0; calcul = false; requete++; apercu = false
        if (!socVoiture) prefs.edit().putFloat("batterie", s.toFloat()).apply()
        voix.taire(); Trajet.fin(); libererPosition()
        traceChange(); prevenir { it.etatChange() }
    }
    fun basculerApercu() { apercu = !apercu; prevenir { it.carteChange(); it.etatChange() } }

    private var requete = 0
    private fun recalcul(travail: (Guidage, Position) -> Trace, fini: (String?) -> Unit) {
        val g = guidage ?: return; val f = derniere ?: return fini("Position inconnue")
        val n = ++requete; calcul = true; prevenir { it.etatChange() }
        fond({ travail(g, f) }) { r ->
            if (n != requete || guidage !== g) return@fond
            calcul = false
            r.onSuccess { val s = soc; g.reprendre(it); suivre(g, s); derniere?.let { p -> etat = g.position(p) }; traceChange() }
            prevenir { it.etatChange() }; fini(r.exceptionOrNull()?.let { it.message ?: "Calcul impossible" })
        }
    }
    private fun capDe(f: Position, v: Double) = if (f.cap != null && v > 3) f.cap else null

    /** « Revenir » : court trajet de retour vers la trace principale, rejointe environ 1 km plus loin. Le reste ne change pas. */
    fun revenir(fini: (String?) -> Unit) = recalcul({ g, f ->
        val r = g.trace; val a = g.arretsRestants; val p = r.projeter(f.ll, max(0.0, g.s - 60))
        val borne = min((a.firstOrNull()?.d ?: r.total) - 60, r.total - 60); val sj = min(max(p.s, g.s) + 1000, borne)
        if (sj <= g.s + 30) complet(g, f, a) else {
            val j = r.pointA(sj); val c = api.depuis(listOf(Demande(f.lon, f.lat), Demande(j.ll.lon, j.ll.lat)), listOf(capDe(f, g.v), j.cap), reglages.options)
            val i = min(r.n - 2, r.segment(sj) + 1)
            Trace(Recomposer.retour(c, r, sj), a.map { it.copy(ci = max(it.ci, i) - i + c.coords.size) })
        }
    }, fini)
    private fun complet(g: Guidage, f: Position, a: List<Arret>): Trace {
        val c = api.depuis(listOf(Demande(f.lon, f.lat)) + a.map { Demande(it.lon, it.lat) }, listOf(capDe(f, g.v)), reglages.options)
        return Trace(c, a.map { it.copy(ci = -1) })
    }
    /** Nouveau trajet complet, seulement sur demande. */
    fun recalculer(fini: (String?) -> Unit) = recalcul({ g, f -> complet(g, f, g.arretsRestants) }, fini)

    /* ------------------------------- Arrêts ------------------------------- */
    /** Ajoute une recharge : au guidage en cours (trajet recalculé depuis la position), sinon au trajet affiché avant le départ. */
    fun ajouterBorne(b: BorneTrajet, fini: (String?) -> Unit) {
        val n = Arret(b.borne.titre, b.borne.lon, b.borne.lat, recharge = true, kw = b.borne.kw, d = b.d)
        if (guidage != null) return recalcul({ g, f -> complet(g, f, (g.arretsRestants + n).sortedBy { it.d }) }, fini)
        val v = variantes.getOrNull(choisie) ?: return fini("Trajet indisponible")
        val (a, p) = Arrets.ajouter(arretsApercu, passagesApercu, n, traceDe(v)); preparer(a, p); fini(null)
    }
    /** Retire une étape ou une recharge, jamais l'arrivée. */
    fun retirer(a: Arret, fini: (String?) -> Unit) {
        val g = guidage; val avant = g?.arretsRestants ?: arretsApercu
        val (l, p) = Arrets.retirer(avant, if (g == null) passagesApercu else emptyList(), a)
        if (l.size == avant.size) return fini("Cet arrêt est déjà passé")
        if (g == null) { preparer(l, p); fini(null) } else recalcul({ q, f -> complet(q, f, Arrets.retirer(q.arretsRestants, emptyList(), a).first) }, fini)
    }
    /** Niveau de batterie visé à une recharge : prévisions refaites, tracé inchangé, aucune requête. */
    fun viser(a: Arret, v: Int) {
        val s = v.coerceIn(20, 100); val g = guidage
        if (g != null) g.trace.viser(a, s) else arretsApercu = arretsApercu.map { if (Arrets.meme(it, a)) it.copy(socVise = s) else it }
        prevenir { it.etatChange() }
    }

    /* ------------------------------- Bornes ------------------------------- */
    private var bornes: List<Borne> = emptyList()
    private var versionBornes = ""
    @Volatile private var reseaux = Reseaux(emptyList())
    private var dispoLe = 0L
    private val tuiles = HashSet<String>()
    private fun borneProche(a: Arret) = bornes.minByOrNull { (it.lon - a.lon) * (it.lon - a.lon) + (it.lat - a.lat) * (it.lat - a.lat) }
    @Synchronized private fun chargerBornes(): List<Borne> {
        if (bornes.isEmpty()) api.bornes().let { (v, l) -> versionBornes = v; bornes = l; reseaux = Reseaux(l); tuiles.clear() }
        if (System.currentTimeMillis() - dispoLe > 120_000) runCatching {
            if (!api.dispo(versionBornes, bornes)) api.bornes().let { (v, l) -> versionBornes = v; bornes = l; reseaux = Reseaux(l); tuiles.clear(); api.dispo(v, l) }     // stations republiées entre-temps
            dispoLe = System.currentTimeMillis()
        }
        return bornes
    }
    private fun nommer(l: List<Borne>) = l.map { it.tuile }.distinct().forEach { t -> if (tuiles.add(t)) runCatching { api.details(versionBornes, t, bornes) }.onFailure { tuiles.remove(t) } }
    fun bornesAutour(max: Int, fini: (Result<List<BorneTrajet>>) -> Unit) { val p = derniere?.ll ?: return fini(Result.failure(IllegalStateException("Position inconnue")))
        val f = filtre; val r = reglages
        fond({ Bornes.autour(chargerBornes(), p, max) { f.passe(it, reseaux) && it.cle !in r.bornesEcartees }.also { l -> nommer(l.map { it.first }) }.map { BorneTrajet(it.first, it.second, 0.0, avis(it.first, reseaux, r.avisReseaux) == Avis.PREFERE) } }, fini) }
    /** Bornes à venir (3 km du tracé au plus) selon les filtres, sans les réseaux « Éviter » ; les « Préférer » passent devant. */
    fun bornesSurTrajet(max: Int, fini: (Result<List<BorneTrajet>>) -> Unit) { val q0 = plan ?: return fini(Result.failure(IllegalStateException("Trajet indisponible"))); val r = q0.trace; val s = q0.s; val non = reglages.bornesEcartees
        val f = filtre; val pref = reglages.avisReseaux
        fond({ val toutes = chargerBornes()
            val l = Bornes.surTrajet(toutes, r, s + 450, r.total, 3000.0) { f.passe(it, reseaux) && it.etat != "busy" && it.cle !in non && avis(it, reseaux, pref) != Avis.EVITE }
                .map { BorneTrajet(it.borne, it.d, it.hors, avis(it.borne, reseaux, pref) == Avis.PREFERE) }
            Bornes.choisir(l, s, r.total, max).also { q -> nommer(q.map { it.borne }) } }, fini) }

    /** Bornes rapides montrées sur la carte centrale : le long du tracé choisi ou suivi, sinon autour de la voiture. */
    var bornesFond: List<Borne> = emptyList(); private set
    private var fondN = 0
    private var fondLe = 0L
    private var fondOu: LL? = null
    private var fondTrace: Any? = null
    private fun traceFond(): Any? = guidage?.trace ?: variantes.getOrNull(choisie)
    private fun fondPerime(f: Position) = reglages.electrique && bornesSurCarte && (SystemClock.elapsedRealtime() - fondLe > 180_000 || fondTrace !== traceFond() ||
        traceFond() == null && fondOu.let { it == null || Geo.dist(it, f.ll) > 5000 })
    fun actualiserFond() {
        val n = ++fondN; fondLe = SystemClock.elapsedRealtime(); fondTrace = traceFond(); fondOu = derniere?.ll
        val p = derniere?.ll
        if (!reglages.electrique || !bornesSurCarte || p == null) { bornesFond = emptyList(); return prevenir { it.bornesChange() } }
        val r = guidage?.trace ?: variantes.getOrNull(choisie)?.let(::traceDe); val s = guidage?.s ?: 0.0; val non = reglages.bornesEcartees; val f = filtre
        val garder = { b: Borne -> f.passe(b, reseaux) && b.cle !in non }
        fond({ val l = chargerBornes(); (if (r != null) Bornes.surTrajet(l, r, s, r.total, 3000.0, garder).map { it.borne } else Bornes.autour(l, p, 150, garder).map { it.first }) }) { x ->
            if (n != fondN) return@fond
            x.onSuccess { bornesFond = it; prevenir { e -> e.bornesChange() } }       // sans réseau : on garde les bornes déjà affichées
        }
    }

    /* ----------------------------- Simulation ----------------------------- */
    // demandée par l'hôte (onAutoDriveEnabled) pour les essais sans rouler, notamment la vérification par Google
    private var simulation: Simulation? = null
    fun simuler() { if (guidage != null && simulation == null) simulation = Simulation().also { it.demarrer() } }
    private class Simulation : Runnable {
        private var arret = 0L; private var attente: Arret? = null
        fun demarrer() { main.post(this) }
        fun arreter() = main.removeCallbacks(this)
        override fun run() {
            val g = guidage ?: return; val r = g.trace
            val p = r.pointA(g.s); val q = r.pointA(min(r.total, g.s + 50))
            val v = (if (q.t > p.t) 50 / (q.t - p.t) else 14.0).coerceIn(4.0, 37.0)
            val b = g.aLaBorne                                       // à une borne : cinq secondes d'attente, puis on repart
            if (b != null && attente !== b) { attente = b; arret = SystemClock.elapsedRealtime() }
            val pause = b != null && SystemClock.elapsedRealtime() - arret < 5000
            val s = if (pause) g.s else min(r.total, g.s + v); val k = r.pointA(s)
            recevoir(Position(k.ll.lon, k.ll.lat, 5.0, if (pause) 0.0 else v, k.cap, System.currentTimeMillis()))
            if (!g.arrive) main.postDelayed(this, 1000)
        }
    }
}
