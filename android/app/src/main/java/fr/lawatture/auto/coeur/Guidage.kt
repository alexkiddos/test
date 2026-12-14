package fr.lawatture.auto.coeur

import kotlin.math.*

data class Position(val lon: Double, val lat: Double, val precision: Double, val vitesse: Double?, val cap: Double?, val t: Long) {
    val ll get() = LL(lon, lat)
}

/** État du guidage à un instant donné : tout ce qu'affichent l'écran central et le combiné. */
data class Etat(
    val s: Double, val consigne: Consigne?, val distance: Double, val suivante: Consigne?,
    val vitesse: Double, val limite: Int, val perdu: String?, val ecart: Double, val arrive: Boolean,
    val prochain: Arret, val prochainT: Double, val prochainD: Double,
    val arriveeT: Double, val arriveeD: Double, val route: String,
)

/** Portage de la classe Session de js/guidage.js, sans affichage ni horloge : une position entre, un état sort. */
class Guidage(
    trace: Trace,
    private val dire: (texte: String, alerte: Boolean) -> Unit = { _, _ -> },
    private val evenement: (type: String, arret: Arret?) -> Unit = { _, _ -> },
) {
    var trace = trace; private set
    var s = 0.0; private set
    var v = 0.0; private set
    var ecart = 0.0; private set
    var perdu: String? = null; private set
    var arrive = false; private set
    var derniere: Position? = null; private set
    /** Nombre d'étapes déjà atteintes sur le tracé en cours. */
    var atteints = 0; private set
    /** Borne où l'on est arrêté : ni « hors du tracé » ni « contresens » pendant les manœuvres de parking. */
    var aLaBorne: Arret? = null; private set
    private var mi = -1
    private var horsN = 0
    private var sensN = 0

    val surTrace get() = horsN < 2
    val arretsRestants get() = trace.arrets.drop(atteints)

    fun demarrer() = maj(true)

    fun position(f: Position): Etat {
        if (arrive) return etat()
        val prec = derniere; derniere = f
        if (f.precision > 80 && prec != null && f.t - prec.t < 10000) return etat()
        val brute = f.vitesse ?: prec?.let { Geo.dist(it.ll, f.ll) / max(.5, (f.t - it.t) / 1000.0) } ?: 0.0
        v = brute * .6 + v * .4
        val cap = if (f.cap != null && v > 3) f.cap else null
        var m = trace.projeter(f.ll, s - 60, s + max(800.0, v * 40), cap)
        if (m.ecart > 60) { val g = trace.projeter(f.ll); if (g.ecart < m.ecart - 20) m = g }
        ecart = m.ecart
        val seuil = max(30.0, min(if (f.precision > 0) f.precision else 10.0, 50.0) * 1.5)
        val contresens = v > 4 && f.cap != null && Geo.ecartCap(f.cap, trace.caps[m.i]) > 120
        horsN = if (m.ecart > seuil) horsN + 1 else 0
        sensN = if (contresens && m.ecart < seuil) sensN + 1 else 0
        if (surTrace) s = max(s - 30, m.s)
        // jamais de recalcul automatique : on signale, le conducteur choisit
        aLaBorne?.let { if (v > 4 && Geo.dist(LL(it.lon, it.lat), f.ll) > 250) { aLaBorne = null; horsN = 0; sensN = 0; evenement("depart", it) } }
        val p = if (aLaBorne != null) null else if (horsN >= 3) "off" else if (sensN >= 4) "wrong" else null
        if (p != null && perdu == null) {
            perdu = p
            dire(if (p == "off") "Vous avez quitté le tracé" else "Vous roulez dans le mauvais sens", true)
            evenement("lost", null)
        } else if (p == null && perdu != null && horsN == 0 && sensN == 0) { perdu = null; evenement("found", null) }
        return maj()
    }

    private fun maj(premier: Boolean = false): Etat {
        while (surTrace && atteints < trace.arrets.size && s >= trace.arrets[atteints].d - 30) {
            val a = trace.arrets[atteints++]
            if (a.final) {
                arrive = true
                dire("Vous êtes arrivé à destination" + if (a.nom.isNotEmpty()) ", ${a.nom}" else "", true)
                evenement("arrive", a); return etat()
            }
            if (a.recharge) aLaBorne = a
            dire("Étape atteinte : ${a.nom}", true); evenement("stop", a)
        }
        val dernierD = if (atteints > 0) trace.arrets[atteints - 1].d else Double.NEGATIVE_INFINITY
        var k = trace.consignes.indexOfFirst { it.d > s + 2 && it.sign != -6 && !(it.sign == 5 && it.d <= dernierD + 31) }
        if (k < 0) k = trace.consignes.size - 1
        val x = trace.consignes.getOrNull(k)
        if (x != null && k != mi) { mi = k; x.dDebut = x.d - s }
        if (x != null && perdu == null && aLaBorne == null) annoncer(x, x.d - s, premier)
        return etat()
    }

    private fun annoncer(x: Consigne, dd: Double, premier: Boolean) {
        val vv = max(v, 8.0); val nx = trace.consignes.getOrNull(x.k + 1)
        val loin = if (vv > 25) 2000.0 else if (vv > 15) 1000.0 else 500.0
        val moyen = max(150.0, vv * 15); val ici = max(30.0, vv * 4.5)
        val puis = if (nx != null && nx.sign != 4 && nx.d - x.d < 150 && x.sign != 4) ", puis " + Phrases.phrase(nx) else ""
        val alerte = x.sign == 4 || x.sign == 5
        fun d(niveau: String, texte: String) { if (x.dit.add(niveau)) dire(texte, alerte) }
        fun dans(suite: String) = "Dans ${Phrases.distanceDite(dd)}, ${Phrases.phrase(x, true)}$suite"
        when {
            premier && dd > moyen -> d("far", dans(""))
            dd <= ici -> if (!alerte) d("now", Phrases.majuscule(Phrases.phrase(x)) + puis)
            dd <= moyen && x.dDebut > moyen * 1.2 -> d("mid", dans(puis))
            dd <= loin && x.dDebut > loin * 1.1 && dd > moyen * 1.5 -> d("far", dans(""))
        }
    }

    fun etat(): Etat {
        val p = trace.pointA(s); val x = trace.consignes.getOrNull(mi)
        val prochain = trace.arrets.getOrNull(atteints) ?: trace.arrets.last(); val fin = trace.arrets.last()
        val nx = x?.let { trace.consignes.getOrNull(it.k + 1) }
        return Etat(s, x, if (x != null) max(0.0, x.d - s) else 0.0,
            if (x != null && nx != null && nx.d - x.d < 150 && x.sign != 4) nx else null,
            v, if (perdu != null) 0 else trace.limiteA(s), perdu, ecart, arrive,
            prochain, max(0.0, prochain.t - p.t), max(0.0, prochain.d - s),
            max(0.0, fin.t - p.t), max(0.0, fin.d - s), trace.routeA(s))
    }

    /** Nouveau tracé qui part de la position actuelle (retour vers le tracé, recalcul demandé, borne ajoutée). */
    fun reprendre(nouveau: Trace) {
        trace = nouveau; s = 0.0; atteints = 0; mi = -1; horsN = 0; sensN = 0; perdu = null; arrive = false; aLaBorne = null
        maj(true)
    }
}

object Recomposer {
    /**
     * « Revenir » : le trajet de retour rejoint la trace principale à la distance [sRejoint], puis la suit telle quelle.
     * La consigne « arrivée » du trajet de retour disparaît : ce n'est qu'un raccord.
     */
    fun retour(retour: Chemin, principal: Trace, sRejoint: Double): Chemin {
        val i = min(principal.n - 2, principal.segment(sRejoint) + 1)
        val p = principal.chemin
        val tete = retour.coords; val dec = tete.size - i           // rang d'un point de la trace principale dans le nouveau tracé
        val coords = tete + p.coords.subList(i, p.coords.size)
        val ins = ArrayList<ConsigneBrute>()
        val fin = tete.size                                           // le raccord (dernier point du retour → premier repris)
        val r = retour.consignes.filter { it.sign != 4 && it.b > it.a }
        r.forEachIndexed { k, x -> ins += if (k == r.size - 1) x.copy(b = fin) else x }
        for (x in p.consignes) {
            if (x.b < i || (x.b == i && x.sign != 4 && x.sign != 5 && x.b > x.a)) continue
            val a = max(x.a, i); val b = max(x.b, a)
            val part = principal.cum[x.b] - principal.cum[x.a]
            val garde = if (part > 0) (principal.cum[b] - principal.cum[a]) / part else if (x.b > x.a) 0.0 else 1.0
            // consigne entamée : sa manœuvre est derrière nous, il en reste « continuez »
            ins += x.copy(sign = if (x.a < i) 0 else x.sign, a = a + dec, b = b + dec, distance = x.distance * garde, temps = x.temps * garde)
        }
        val details = (retour.details.keys + p.details.keys).associateWith { k ->
            retour.details[k].orEmpty() + p.details[k].orEmpty().filter { it.b > i }.map { Detail(max(it.a, i) + dec, it.b + dec, it.v) }
        }
        return Chemin(coords, ins.sumOf { it.distance }, ins.sumOf { it.temps }, ins, emptyList(), details)
    }
}
