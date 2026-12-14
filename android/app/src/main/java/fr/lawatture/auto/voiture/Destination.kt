package fr.lawatture.auto.voiture

import android.content.Intent
import android.net.Uri
import androidx.car.app.CarContext
import androidx.car.app.Screen
import fr.lawatture.auto.coeur.Arret
import fr.lawatture.auto.coeur.Lieu

/** Destination reçue d'une autre appli : geo:48.85,2.35, geo:0,0?q=48.85,2.35(Nom), geo:0,0?q=adresse ou google.navigation:q=… */
class Destination private constructor(val lieu: Lieu?, val recherche: String) {
    fun ecran(car: CarContext, carte: EcranCarte): Screen =
        lieu?.let { ApercuEcran(car, carte, it.nom, listOf(Arret(it.nom, it.lon, it.lat))) } ?: RechercheEcran(car, carte, recherche)

    companion object {
        private val POINT = Regex("^\\s*(-?\\d+(?:\\.\\d+)?)\\s*,\\s*(-?\\d+(?:\\.\\d+)?)\\s*(?:\\((.*)\\))?\\s*$")
        fun lire(i: Intent?): Destination? = i?.data?.let { analyser(it.scheme.orEmpty(), Uri.decode(it.encodedSchemeSpecificPart.orEmpty().replace('+', ' '))) }
        fun analyser(schema: String, reste: String): Destination? {
            if (schema != "geo" && schema != "google.navigation") return null
            val params = reste.substringAfter('?', if (schema == "geo") "" else reste)
            val q = Regex("(?:^|&)q=([^&]*)").find(params)?.groupValues?.get(1).orEmpty()
            point(q)?.let { return Destination(it, "") }
            if (q.isNotBlank()) return Destination(null, q.trim())
            return if (schema == "geo") point(reste.substringBefore('?').substringBefore(';'))?.let { Destination(it, "") } else null
        }
        private fun point(t: String): Lieu? {
            val m = POINT.find(t) ?: return null; val lat = m.groupValues[1].toDouble(); val lon = m.groupValues[2].toDouble()
            if (lat == 0.0 && lon == 0.0 || lat !in -90.0..90.0 || lon !in -180.0..180.0) return null
            return Lieu(m.groupValues[3].ifBlank { "Destination" }, "", lon, lat)
        }
    }
}
