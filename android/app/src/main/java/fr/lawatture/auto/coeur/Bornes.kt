package fr.lawatture.auto.coeur

import kotlin.math.*

class Borne(val id: Int, val lon: Double, val lat: Double, val kw: Double, val points: Int, val reseaux: List<String>) {
    var lieu = ""; var adresse = ""
    /** Points libres et points renseignés ; null = pas de donnée en direct. */
    var libres: Int? = null; var suivis = 0
    val ll get() = LL(lon, lat)
    val rapide get() = kw >= 50
    /** Même règle que le site : sans donnée, libre (au moins un point) ou occupée. */
    val etat get() = if (libres == null) "none" else if (libres!! > 0) "free" else "busy"
    /** Même clé que le site pour les bornes écartées. */
    val cle get() = String.format(java.util.Locale.ROOT, "%.4f,%.4f", lon, lat)
    val titre get() = lieu.ifEmpty { reseaux.joinToString(" · ") }.ifEmpty { "Borne" }
    val tuile get() = "${floor(lon * 2).toInt()}_${floor(lat * 2).toInt()}"
}
/** Borne le long du tracé : distance depuis le départ et éloignement du tracé. */
class BorneTrajet(val borne: Borne, val d: Double, val hors: Double, val preferee: Boolean = false) {
    /** Détour estimé comme sur le site : aller et retour à 45 km/h, négligé à moins de 300 m du tracé. */
    val detour get() = if (hors < 300) "sur le trajet" else "détour +${max(1, Phrases.rond(hors * 2 / 1000 / 45 * 60))} min"
}

object Bornes {
    fun autour(toutes: List<Borne>, p: LL, max: Int, garder: (Borne) -> Boolean = { it.rapide }): List<Pair<Borne, Double>> {
        val kx = cos(p.lat * Geo.RAD)
        return toutes.asSequence().filter(garder)
            .map { it to hypot((it.lon - p.lon) * kx, it.lat - p.lat) * 111195 }
            .sortedBy { it.second }.take(max).toList()
    }
    /** Une borne par portion du trajet, la plus intéressante : puissance, disponibilité, peu de détour, et d'abord les réseaux préférés. */
    fun choisir(l: List<BorneTrajet>, d0: Double, total: Double, max: Int): List<BorneTrajet> {
        val bloc = max(5000.0, (total - d0) / max)
        return l.groupBy { ((it.d - d0) / bloc).toInt() }.values.map { q -> q.maxBy { b -> min(b.borne.kw, 200.0) + (if (b.borne.etat == "free") 60 else 0) + (if (b.preferee) 200 else 0) - b.hors / 30 } }
            .sortedBy { it.d }.take(max)
    }
    /** Bornes voulues ([garder], rapides par défaut) à moins de [couloir] mètres du tracé, entre d0 et d1, dans l'ordre du trajet. */
    fun surTrajet(toutes: List<Borne>, r: Trace, d0: Double, d1: Double, couloir: Double, garder: (Borne) -> Boolean = { it.rapide }): List<BorneTrajet> {
        // repères tous les 2 km environ : écarte vite les bornes lointaines, la projection exacte ne sert qu'aux proches
        val pas = 2000.0; val cases = HashMap<Long, MutableList<Double>>()
        val g = 0.1                                          // case ≈ 11 km × 7 km, plus large que couloir + pas
        fun cle(x: Int, y: Int) = x.toLong() * 100000 + y
        var d = max(0.0, d0)
        while (d <= min(r.total, d1) + pas) { val q = r.pointA(d).ll; cases.getOrPut(cle(floor(q.lon / g).toInt(), floor(q.lat / g).toInt())) { ArrayList() } += d; d += pas }
        val out = ArrayList<BorneTrajet>()
        for (b in toutes) {
            val x = floor(b.lon / g).toInt(); val y = floor(b.lat / g).toInt(); var mieux = Double.POSITIVE_INFINITY; var sd = 0.0
            for (i in -1..1) for (j in -1..1) for (s in cases[cle(x + i, y + j)].orEmpty()) { val e = Geo.dist(r.pointA(s).ll, b.ll); if (e < mieux) { mieux = e; sd = s } }
            if (mieux > couloir + pas || !garder(b)) continue
            val m = r.projeter(b.ll, sd - pas * 2, sd + pas * 2)
            if (m.ecart <= couloir && m.s in d0..d1) out += BorneTrajet(b, m.s, m.ecart)
        }
        return out.sortedBy { it.d }
    }
}
