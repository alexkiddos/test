package fr.lawatture.auto.coeur

import kotlin.math.*

/*
 * Portage Kotlin de js/guidage.js (géométrie, préparation du tracé, consignes).
 * Le guidage doit continuer quand la carte n'est plus affichée (autre appli à l'écran, téléphone verrouillé) :
 * il ne peut donc pas dépendre d'une page web. Le test PariteTest compare ce portage à guidage.js : si l'un
 * des deux change sans l'autre, le test échoue.
 */

/** Point géographique, dans l'ordre de GraphHopper : longitude, latitude. */
data class LL(val lon: Double, val lat: Double)

data class Arret(
    val nom: String, val lon: Double, val lat: Double,
    val recharge: Boolean = false, val socVise: Int = 80, val kw: Double = 0.0,
    val final: Boolean = false, val ci: Int = -1, val d: Double = 0.0, val t: Double = 0.0,
)

/** Réponse GraphHopper, déjà lue (voir Api.kt). Temps en millisecondes, distances en mètres. */
class Chemin(
    val coords: List<LL>, val distance: Double, val temps: Double,
    val consignes: List<ConsigneBrute>, val accroches: List<LL>,
    val details: Map<String, List<Detail>>,
)
data class ConsigneBrute(val sign: Int, val rue: String, val ref: String, val sortie: Int, val a: Int, val b: Int, val distance: Double, val temps: Double)
data class Detail(val a: Int, val b: Int, val v: String)

class Consigne(val k: Int, val sign: Int, val rue: String, var ref: String, val sortie: Int, val a: Int, val b: Int, val temps: Double) {
    var d = 0.0
    /** Angle réel de la manœuvre mesuré sur le tracé, positif vers la droite. */
    var delta = 0.0
    var genre = "straight"
    var dDebut = 0.0
    val dit = HashSet<String>()
}
data class Limite(val d0: Double, val d1: Double, val v: Int)
data class PointTrace(val ll: LL, val cap: Double, val t: Double, val i: Int)
data class Projection(val ecart: Double, val s: Double, val i: Int)

object Geo {
    const val RAD = PI / 180
    fun dist(a: LL, b: LL): Double {
        val s = sin((b.lat - a.lat) * RAD / 2).pow(2) + cos(a.lat * RAD) * cos(b.lat * RAD) * sin((b.lon - a.lon) * RAD / 2).pow(2)
        return 12742e3 * asin(sqrt(s))
    }
    fun cap(a: LL, b: LL): Double {
        val y = sin((b.lon - a.lon) * RAD) * cos(b.lat * RAD)
        val x = cos(a.lat * RAD) * sin(b.lat * RAD) - sin(a.lat * RAD) * cos(b.lat * RAD) * cos((b.lon - a.lon) * RAD)
        return (atan2(y, x) / RAD + 360) % 360
    }
    /** Écart signé entre deux caps, entre -180 et 180. */
    fun tourne(a: Double, b: Double) = ((b - a) % 360 + 540) % 360 - 180
    fun ecartCap(a: Double, b: Double) = abs(tourne(b, a))
}

class Trace(val chemin: Chemin, arrets: List<Arret>) {
    val c = chemin.coords
    val n = c.size
    val cum = DoubleArray(n)
    val tcum = DoubleArray(n)
    val caps = DoubleArray(n)
    val consignes: List<Consigne>
    val limites: List<Limite>
    var arrets: List<Arret>; private set
    val total: Double get() = cum[n - 1]
    val temps: Double get() = tcum[n - 1]

    init {
        require(n >= 2) { "Tracé vide" }
        for (i in 1 until n) cum[i] = cum[i - 1] + Geo.dist(c[i - 1], c[i])
        for (i in 0 until n - 1) caps[i] = Geo.cap(c[i], c[i + 1])
        caps[n - 1] = caps[n - 2]
        // points confondus : cap du segment voisin, sinon cap 0 parasite
        for (i in 1 until n - 1) if (cum[i + 1] - cum[i] < 1) caps[i] = caps[i - 1]
        for (i in n - 3 downTo 0) if (cum[i + 1] - cum[i] < 1) caps[i] = caps[i + 1]
        consignes = chemin.consignes.mapIndexed { k, x -> Consigne(k, x.sign, x.rue, x.ref, x.sortie, x.a, x.b, x.temps / 1000) }
        if (consignes.isNotEmpty()) for (x in consignes) {
            val l = (cum[x.b] - cum[x.a]).let { if (it == 0.0) 1.0 else it }
            for (i in x.a + 1..x.b) tcum[i] = tcum[x.a] + x.temps * (cum[i] - cum[x.a]) / l
        } else for (i in 1 until n) tcum[i] = chemin.temps / 1000 * cum[i] / max(1.0, cum[n - 1])
        for (q in chemin.details["street_ref"].orEmpty()) for (x in consignes)
            if (x.ref.isEmpty() && q.v.isNotEmpty() && x.a >= q.a && x.a < q.b) x.ref = q.v
        for (x in consignes) x.d = cum[x.a]
        for (x in consignes) {
            val d = x.d; val out = if (x.sign == 6) cum[x.b] else d
            x.delta = if (d < 1 || out >= total - 1) 0.0
            else Geo.tourne(capEntre(max(0.0, d - 30), d), capEntre(out, out + 30))
            x.genre = Phrases.genre(x)
        }
        limites = chemin.details["max_speed"].orEmpty().mapNotNull { q ->
            val v = q.v.toDoubleOrNull()?.roundToInt() ?: 0
            if (v > 0) Limite(cum[q.a], cum[q.b], v) else null
        }
        val idx = indices(chemin.accroches.ifEmpty { listOf(c[0]) + arrets.map { LL(it.lon, it.lat) } })
        this.arrets = arrets.mapIndexed { k, a ->
            val i = if (a.ci >= 0) min(n - 1, a.ci) else idx.getOrElse(k + 1) { n - 1 }
            a.copy(ci = i, d = cum[i], t = tcum[i])
        }
    }

    /** Change le niveau visé d'une recharge : le tracé ne bouge pas. */
    fun viser(a: Arret, soc: Int) { arrets = arrets.map { if (Arrets.meme(it, a)) it.copy(socVise = soc) else it } }

    private fun capEntre(d0: Double, d1: Double) = Geo.cap(pointA(d0).ll, pointA(d1).ll)

    /** Rang dans le tracé des points demandés, dans l'ordre. */
    private fun indices(w: List<LL>): List<Int> {
        val r = mutableListOf(0)
        for (j in 1 until w.size - 1) {
            var k = r[j - 1]; var mieux = Double.POSITIVE_INFINITY
            for (i in r[j - 1] until n) {
                val d = (c[i].lon - w[j].lon).pow(2) + (c[i].lat - w[j].lat).pow(2)
                if (d < mieux) { mieux = d; k = i }
            }
            r += k
        }
        return r + (n - 1)
    }

    fun segment(s: Double): Int {
        var lo = 0; var hi = n - 1
        while (hi - lo > 1) { val m = (lo + hi) shr 1; if (cum[m] <= s) lo = m else hi = m }
        return lo
    }

    fun pointA(s0: Double): PointTrace {
        val s = s0.coerceIn(0.0, total)
        val i = segment(s); val j = min(i + 1, n - 1); val l = cum[j] - cum[i]
        val t = if (l > 0) (s - cum[i]) / l else 0.0
        return PointTrace(LL(c[i].lon + (c[j].lon - c[i].lon) * t, c[i].lat + (c[j].lat - c[i].lat) * t), caps[i], tcum[i] + (tcum[j] - tcum[i]) * t, i)
    }

    /** Projection d'une position sur le tracé entre s0 et s1 ; cap : départage un aller-retour sur la même rue. */
    fun projeter(p: LL, s0: Double = 0.0, s1: Double = Double.POSITIVE_INFINITY, cap: Double? = null): Projection {
        val kx = cos(p.lat * Geo.RAD); val m = 111195.0
        val i0 = segment(max(0.0, s0)); val i1 = min(n - 2, segment(min(total, s1)) + 1)
        var r = Projection(Double.POSITIVE_INFINITY, 0.0, 0); var eff = Double.POSITIVE_INFINITY
        for (i in i0..i1) {
            val ax = (c[i].lon - p.lon) * kx * m; val ay = (c[i].lat - p.lat) * m
            val dx = (c[i + 1].lon - p.lon) * kx * m - ax; val dy = (c[i + 1].lat - p.lat) * m - ay
            val l2 = dx * dx + dy * dy
            val t = if (l2 > 0) (-(ax * dx + ay * dy) / l2).coerceIn(0.0, 1.0) else 0.0
            val off = hypot(ax + dx * t, ay + dy * t)
            val pen = if (cap != null && Geo.ecartCap(caps[i], cap) > 100) 40.0 else 0.0
            if (off + pen < eff) { eff = off + pen; r = Projection(off, cum[i] + (cum[i + 1] - cum[i]) * t, i) }
        }
        return r
    }

    fun limiteA(s: Double) = limites.firstOrNull { s >= it.d0 && s < it.d1 }?.v ?: 0
    /** Route suivie à la distance s : numéro ou nom, pour le combiné. */
    fun routeA(s: Double): String = consignes.lastOrNull { it.d <= s + 1 }?.let { Phrases.refCourte(it.ref).ifEmpty { it.rue } } ?: ""
}

object Phrases {
    fun genre(x: Consigne): String {
        val s = x.sign
        when (s) {
            4 -> return "flag"; 5 -> return "stop"; 6 -> return "roundabout"; 7 -> return "keep-right"; -7 -> return "keep-left"
            -98, -8, 8 -> return "uturn"; 0, -6 -> return "straight"
        }
        if (x.delta == 0.0) return (if (abs(s) == 1) "slight-" else if (abs(s) == 3) "sharp-" else "turn-") + if (s > 0) "right" else "left"
        val a = abs(x.delta)
        if (a >= 160) return "uturn"
        return (if (a < 40) "slight-" else if (a < 125) "turn-" else "sharp-") + if (x.delta > 0) "right" else "left"
    }
    private val BASE = mapOf(
        "turn-right" to "tournez à droite", "turn-left" to "tournez à gauche",
        "slight-right" to "tournez légèrement à droite", "slight-left" to "tournez légèrement à gauche",
        "sharp-right" to "tournez fortement à droite", "sharp-left" to "tournez fortement à gauche",
        "keep-right" to "serrez à droite", "keep-left" to "serrez à gauche", "uturn" to "faites demi-tour",
        "straight" to "continuez tout droit", "roundabout" to "au rond-point",
        "flag" to "vous êtes arrivé à destination", "stop" to "vous êtes arrivé à l'étape",
    )
    private fun rang(n: Int) = when (n) { 1 -> "première"; 2 -> "deuxième"; 3 -> "troisième"; 4 -> "quatrième"; 5 -> "cinquième"; else -> "${n}e" }
    private val REF = Regex("^([ADNEM])\\s?(\\d)")
    fun refCourte(ref: String) = if (ref.isEmpty()) "" else ref.split(';', ',')[0].trim().replace(REF, "$1 $2")
    /** Texte affiché : « A 13 · Avenue de Caen ». */
    fun route(x: Consigne): String = listOf(refCourte(x.ref), if (x.rue != x.ref) x.rue else "").filter { it.isNotEmpty() }.joinToString(" · ")
    fun phrase(x: Consigne, futur: Boolean = false): String {
        if (futur && x.sign == 4) return "vous arriverez à destination"
        if (futur && x.sign == 5) return "vous arriverez à l'étape"
        var p = BASE[x.genre] ?: BASE.getValue("straight")
        if (x.sign == 6) p += if (x.sortie > 0) ", prenez la ${rang(x.sortie)} sortie" else ", continuez"
        if (x.sign == 4 || x.sign == 5) return p
        val ref = refCourte(x.ref); val nom = if (x.rue != x.ref) x.rue else ""
        val sur = if (ref.isNotEmpty()) (if (Regex("^[AE]\\s").containsMatchIn(ref)) "l'" else "la ") + ref else nom
        if (sur.isNotEmpty()) p += (if (x.sign == 6) " vers " else " sur ") + sur
        return p
    }
    fun distanceDite(d: Double): String {
        if (d >= 950) {
            val k = rond(d / 100) / 10.0
            return "${if (k % 1.0 == 0.0) k.toInt().toString() else k.toString().replace('.', ',')} kilomètre${if (k >= 2) "s" else ""}"
        }
        return "${if (d >= 200) rond(d / 50) * 50 else max(10, rond(d / 10) * 10)} mètres"
    }
    fun majuscule(t: String) = t.replaceFirstChar { it.uppercase() }
    /** Math.round de JavaScript (0,5 vers le haut). */
    fun rond(v: Double) = floor(v + 0.5).toInt()
}
