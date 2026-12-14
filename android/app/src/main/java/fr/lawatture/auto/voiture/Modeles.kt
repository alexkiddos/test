package fr.lawatture.auto.voiture

import androidx.car.app.model.CarColor
import androidx.car.app.model.CarIcon
import androidx.car.app.model.CarText
import androidx.car.app.model.Distance
import androidx.car.app.navigation.model.Destination
import androidx.car.app.navigation.model.Maneuver
import androidx.car.app.navigation.model.Step
import androidx.car.app.navigation.model.TravelEstimate
import androidx.car.app.navigation.model.Trip
import androidx.core.graphics.drawable.IconCompat
import fr.lawatture.auto.Moteur
import fr.lawatture.auto.coeur.Consigne
import fr.lawatture.auto.coeur.Etat
import fr.lawatture.auto.coeur.Phrases
import java.time.Duration
import java.time.ZonedDateTime
import kotlin.math.max

/** Traduction de l'état du guidage dans les objets d'Android Auto, pour l'écran central comme pour le combiné. */
object Modeles {
    /** Bleu nuit du bandeau de manœuvre du site. */
    val BANDEAU: CarColor = CarColor.createCustom(0xFF143A7B.toInt(), 0xFF143A7B.toInt())

    fun distance(m: Double): Distance = when {
        m >= 10000 -> Distance.create(Phrases.rond(m / 1000).toDouble(), Distance.UNIT_KILOMETERS)
        m >= 1000 -> Distance.create(Phrases.rond(m / 100) / 10.0, Distance.UNIT_KILOMETERS_P1)
        m >= 300 -> Distance.create(Phrases.rond(m / 50) * 50.0, Distance.UNIT_METERS)
        else -> Distance.create(Phrases.rond(m / 10) * 10.0, Distance.UNIT_METERS)
    }
    fun duree(s: Double): String { val m = max(1, Phrases.rond(s / 60)); return if (m < 60) "$m min" else "${m / 60} h ${(m % 60).toString().padStart(2, '0')}" }
    fun pct(p: Double): String { val r = Phrases.rond(p); return (if (r < 0) "−${-r}" else "$r") + " %" }

    /** Type normalisé de la manœuvre : c'est lui que dessinent les combinés sans carte et les affichages tête haute. */
    fun type(x: Consigne): Int = when (x.genre) {
        "flag", "stop" -> Maneuver.TYPE_DESTINATION
        "roundabout" -> if (x.sortie > 0) Maneuver.TYPE_ROUNDABOUT_ENTER_AND_EXIT_CCW_WITH_ANGLE else Maneuver.TYPE_ROUNDABOUT_ENTER_CCW
        "keep-right" -> Maneuver.TYPE_KEEP_RIGHT
        "keep-left" -> Maneuver.TYPE_KEEP_LEFT
        "uturn" -> if (x.sign == 8 || x.delta > 0) Maneuver.TYPE_U_TURN_RIGHT else Maneuver.TYPE_U_TURN_LEFT
        "slight-right" -> Maneuver.TYPE_TURN_SLIGHT_RIGHT
        "slight-left" -> Maneuver.TYPE_TURN_SLIGHT_LEFT
        "turn-right" -> Maneuver.TYPE_TURN_NORMAL_RIGHT
        "turn-left" -> Maneuver.TYPE_TURN_NORMAL_LEFT
        "sharp-right" -> Maneuver.TYPE_TURN_SHARP_RIGHT
        "sharp-left" -> Maneuver.TYPE_TURN_SHARP_LEFT
        else -> Maneuver.TYPE_STRAIGHT
    }
    /** Rond-point pris dans le sens inverse des aiguilles d'une montre : 90° = à droite, 180° = en face, 270° = à gauche. */
    fun angleSortie(x: Consigne) = Phrases.rond(180 - x.delta).coerceIn(1, 360)

    private fun manoeuvre(x: Consigne): Maneuver {
        val b = Maneuver.Builder(type(x)).setIcon(CarIcon.Builder(IconCompat.createWithBitmap(Picto.bitmap(x, 128))).build())
        if (x.genre == "roundabout" && x.sortie > 0) b.setRoundaboutExitNumber(x.sortie).setRoundaboutExitAngle(angleSortie(x))
        return b.build()
    }
    fun etape(x: Consigne, e: Etat?): Step {
        val nom = if (x.sign == 4 || x.sign == 5) e?.prochain?.nom.orEmpty() else ""
        val texte = nom.ifEmpty { Phrases.route(x) }.ifEmpty { Phrases.majuscule(Phrases.phrase(x)) }
        val b = Step.Builder(texte).setManeuver(manoeuvre(x))
        Phrases.route(x).let { if (it.isNotEmpty()) b.setRoad(it) }
        return b.build()
    }
    private fun estime(m: Double, s: Double) = TravelEstimate.Builder(distance(m), ZonedDateTime.now().plusSeconds(s.toLong())).setRemainingTime(Duration.ofSeconds(s.toLong()))

    /** Arrivée, temps de charge compris ; batterie prévue en mode Électrique (hôtes de niveau 5 et plus). */
    fun arrivee(e: Etat, niveau: Int): TravelEstimate {
        val b = estime(e.arriveeD, e.arriveeT + Moteur.chargeRestante())
        if (Moteur.reglages.electrique && niveau >= 5) {
            val p = Moteur.socA(e.s + e.arriveeD)
            // prochaine recharge d'abord ; la voiture prend la version courte si la place manque
            val borne = Moteur.plan?.etapes?.firstOrNull { it.arret.recharge }; val court = pct(p) + " à l'arrivée"
            b.setTripText(if (borne == null) CarText.create(court) else CarText.Builder("${pct(borne.soc)} à la borne · $court").addVariant(court).build())
            if (p < 5) b.setRemainingDistanceColor(CarColor.RED)
        }
        return b.build()
    }

    fun trajet(e: Etat, calcul: Boolean): Trip {
        val b = Trip.Builder()
        b.addDestination(Destination.Builder().setName(e.prochain.nom.ifEmpty { "Destination" }).build(), estime(e.prochainD, e.prochainT).build())
        if (e.route.isNotEmpty()) b.setCurrentRoad(e.route)
        val x = e.consigne
        if (calcul || x == null || e.perdu != null) return b.setLoading(calcul || e.perdu != null).build()
        val r = Moteur.guidage?.trace
        fun temps(c: Consigne) = if (r == null) 0.0 else max(0.0, r.tcum[c.a] - r.pointA(e.s).t)
        b.addStep(etape(x, e), estime(e.distance, temps(x)).build())
        e.suivante?.let { b.addStep(etape(it, e), estime(it.d - e.s, temps(it)).build()) }
        return b.build()
    }
}
