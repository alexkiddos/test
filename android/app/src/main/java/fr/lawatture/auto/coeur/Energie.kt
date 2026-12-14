package fr.lawatture.auto.coeur

import kotlin.math.*

/** Profil du véhicule, tel que l'appli web l'enregistre (ve:cars). */
class Vehicule(val nom: String, val kwh: Double, val wh: Map<String, Double>, val courbe: List<Double>, val facteur: Double)

/** Même modèle que js/app.js : Wh/km(v) = A + B·v², interpolé selon la température. */
class Energie(private val car: Vehicule, tempC: Double, private val vmax: Int) {
    private val f = ((tempC + 10) / 33).coerceIn(0.0, 1.0)
    private fun mix(c: String, m: String): Double { val a = car.wh.getValue(c); return (a + (car.wh.getValue(m) - a) * f) * car.facteur }
    private val ville = mix("cityC", "cityM"); private val auto = mix("hwyC", "hwyM"); private val mixte = mix("combC", "combM")
    private val b = max(0.0, (auto - ville) / (110.0 * 110 - 35.0 * 35)); private val a = ville - b * 35 * 35
    fun whKm(v: Double) = if (v <= 35) ville else a + b * v * v

    fun cumul(r: Trace): DoubleArray {
        val e = DoubleArray(r.n)
        for (i in 1 until r.n) {
            val dd = r.cum[i] - r.cum[i - 1]; val dt = r.tcum[i] - r.tcum[i - 1]
            var wh = mixte
            if (dt > 0 && dd > 0) { var v = dd / dt * 3.6; if (vmax > 0) v = min(v, vmax.toDouble()); wh = whKm(v.coerceIn(5.0, 200.0)) }
            e[i] = e[i - 1] + dd / 1000 * wh
        }
        return e
    }
    fun pct(wh: Double) = wh / (car.kwh * 10)
    /** % de batterie dépensé entre les distances d0 et d1 ; [e] = cumul(r). */
    fun pctEntre(r: Trace, e: DoubleArray, d0: Double, d1: Double): Double {
        fun at(d: Double): Double { val s = d.coerceIn(0.0, r.total); val i = r.segment(s); val l = r.cum[i + 1] - r.cum[i]
            return e[i] + if (l > 0) (e[i + 1] - e[i]) * (s - r.cum[i]) / l else 0.0 }
        return if (d1 > d0) pct(at(d1) - at(d0)) else 0.0
    }
    /** % dépensé pour m mètres hors du tracé, à 50 km/h. */
    fun pctHors(m: Double) = pct(m / 1000 * whKm(50.0))
    private fun courbeA(p: Double): Double { val x = (p / 10).coerceIn(0.0, 10.0); val i = min(9, x.toInt()); return car.courbe[i] + (car.courbe[i + 1] - car.courbe[i]) * (x - i) }
    /** Durée d'une recharge de a à b %, en minutes, sur une borne de kw kW. */
    fun minutes(a: Double, b: Double, kw: Double): Int {
        var h = 0.0; var x = max(0.0, floor(a))
        while (x < b) { h += car.kwh / 100 / max(3.0, min(if (kw > 0) kw else 50.0, courbeA(x + .5))); x++ }
        return Phrases.rond(h * 60 + 3)
    }
}
