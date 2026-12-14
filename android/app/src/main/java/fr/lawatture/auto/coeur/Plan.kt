package fr.lawatture.auto.coeur

import kotlin.math.max

/** Passage prévu à un arrêt. [t] : secondes depuis maintenant, recharges précédentes comprises. */
class Prevision(val arret: Arret, val t: Double, val d: Double, val soc: Double, val socDepart: Double, val minutes: Int)

/** Batterie et horaires sur un tracé, depuis la distance [s] avec [soc] % : même calcul avant le départ et en route. */
class Plan(val trace: Trace, private val cumul: DoubleArray, private val energie: Energie, val s: Double, val soc: Double, val arrets: List<Arret>, private val kw: (Arret) -> Double = { it.kw }) {
    val etapes: List<Prevision> = run {
        var pos = s; var v = soc; var attente = 0.0; val t0 = trace.pointA(s).t
        arrets.map { a ->
            v -= energie.pctEntre(trace, cumul, pos, a.d); pos = max(pos, a.d)
            val arrivee = v; val but = a.socVise.toDouble()
            val min = if (a.recharge && but > v) energie.minutes(max(0.0, v), but, kw(a)) else 0
            val p = Prevision(a, max(0.0, a.t - t0) + attente, max(0.0, a.d - s), arrivee, if (a.recharge) max(v, but) else v, min)
            v = p.socDepart; attente += min * 60.0; p
        }
    }
    val charge: Double get() = etapes.sumOf { it.minutes * 60.0 }
    /** Batterie prévue à la distance d, après [hors] mètres de détour. */
    fun socA(d: Double, hors: Double = 0.0): Double {
        val p = etapes.lastOrNull { it.arret.d < d }
        return (p?.socDepart ?: soc) - energie.pctEntre(trace, cumul, p?.arret?.d?.let { max(it, s) } ?: s, d) - energie.pctHors(hors)
    }
}

/** Modification de la liste des arrêts, départ non compris. Les points de passage (sans arrêt) gardent leur place. */
object Arrets {
    fun meme(a: Arret, b: Arret) = a.lon == b.lon && a.lat == b.lat && a.recharge == b.recharge
    fun demandes(arrets: List<Arret>, passages: List<Demande>) = passages.ifEmpty { arrets.map { Demande(it.lon, it.lat) } }
    fun retirer(arrets: List<Arret>, passages: List<Demande>, a: Arret): Pair<List<Arret>, List<Demande>> {
        val k = arrets.indexOfFirst { meme(it, a) }
        if (k < 0 || k == arrets.size - 1) return arrets to passages                 // introuvable, ou l'arrivée
        val p = passages.toMutableList(); if (p.isNotEmpty()) { val i = p.indices.filter { !p[it].passage }.getOrNull(k); if (i != null) p.removeAt(i) }
        return arrets.filterIndexed { i, _ -> i != k } to p
    }
    /** [n] est placé selon sa distance [Arret.d] sur le tracé affiché. */
    fun ajouter(arrets: List<Arret>, passages: List<Demande>, n: Arret, r: Trace): Pair<List<Arret>, List<Demande>> {
        val k = r.arrets.indexOfFirst { it.d > n.d }.let { if (it < 0) arrets.size - 1 else it }
        if (passages.isEmpty()) return arrets.toMutableList().apply { add(k, n) } to emptyList()
        // entre l'arrêt précédent et le suivant, avant le premier point de passage situé plus loin
        val rangs = passages.indices.filter { !passages[it].passage }; val debut = if (k == 0) 0 else rangs[k - 1] + 1
        var pos = if (k == 0) 0.0 else r.arrets[k - 1].d; var i = debut
        while (i < rangs[k]) { val d = r.projeter(LL(passages[i].lon, passages[i].lat), pos, r.arrets[k].d).s; if (d > n.d) break; pos = d; i++ }
        return arrets.toMutableList().apply { add(k, n) } to passages.toMutableList().apply { add(i, Demande(n.lon, n.lat)) }
    }
}
