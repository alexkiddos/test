package fr.lawatture.auto.coeur

import java.text.Normalizer

/**
 * Réseaux regroupés, portage de buildNetGroups() de js/app.js : « Electra A7 » est rattaché à « Electra ».
 * Les filtres et préférences du téléphone portent sur ces noms regroupés.
 */
class Reseaux(bornes: List<Borne>) {
    private val groupes = HashMap<String, String>()
    init {
        val noms = LinkedHashSet<String>(); bornes.forEach { noms += it.reseaux }
        val parCle = LinkedHashMap<String, String>(); noms.sorted().forEach { n -> parCle.getOrPut(cle(n)) { n } }
        val bases = parCle.keys.filter { it.length >= 3 && it !in SEULS && !it.startsWith("izivia") }.sortedBy { it.length }
        for (n in noms) { val k = cle(n)
            val b = if (k.startsWith("izivia")) null else bases.firstOrNull { it != k && k.startsWith(it) && k[it.length] in " -,(" }
            groupes[n] = parCle.getValue(b ?: k) }
    }
    fun groupe(n: String) = groupes[n] ?: n

    private companion object {
        val SEULS = setOf("izivia", "hotel", "parking", "camping", "garage", "mairie", "commune", "ville", "groupe", "borne", "station")
        val ESPACES = Regex("[\\s\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+")
        val ACCENTS = Regex("\\p{M}")
        fun cle(t: String): String { val s = StringBuilder(); var i = 0
            while (i < t.length) { val n = Character.charCount(t.codePointAt(i)); val c = t.substring(i, i + n); i += n
                val f = Normalizer.normalize(c, Normalizer.Form.NFD).replace(ACCENTS, "").lowercase(); s.append(if (f.length == 1) f else c.lowercase()) }
            return s.toString().replace(ESPACES, " ").trim() }
    }
}

/** Filtres de bornes du site (ve:filters). [vitesse] : 0 tout, 1 moins de 22 kW, 2 ≥ 22, 3 ≥ 50, 4 ≥ 150 kW. */
data class FiltreBornes(val vitesse: Int = 0, val points: Int = 0, val reseaux: List<String> = emptyList(), val exclure: Boolean = false) {
    fun passe(b: Borne, r: Reseaux): Boolean {
        // comme sur le site le long d'un trajet : sans filtre de puissance, bornes rapides seulement
        val c = classe(b.kw); if (!(when (vitesse) { 0 -> b.rapide; 1 -> c == 1; else -> c >= vitesse })) return false
        if (b.points < points) return false
        if (reseaux.isEmpty()) return true
        val voulus = reseaux.mapTo(HashSet()) { r.groupe(it) }
        return b.reseaux.any { r.groupe(it) in voulus } != exclure
    }
    /** Résumé court pour l'écran de la voiture. */
    val texte: String get() = listOfNotNull(
        when (vitesse) { 1 -> "moins de 22 kW"; 2 -> "22 kW et plus"; 4 -> "150 kW et plus"; else -> "50 kW et plus" },
        if (points > 0) "$points points et plus" else null,
        if (reseaux.isEmpty()) null else (if (exclure) "sans " else "") + if (reseaux.size <= 2) reseaux.joinToString(", ") else "${reseaux.size} réseaux").joinToString(" · ")
    companion object { fun classe(kw: Double) = if (kw >= 150) 4 else if (kw >= 50) 3 else if (kw >= 22) 2 else 1 }
}
/** Sélection de réseaux enregistrée sur le téléphone (« Mes réseaux »). */
class Selection(val nom: String, val reseaux: List<String>, val exclure: Boolean)

/** « Préférer » et « Éviter » d'un réseau (ve:netPref). */
enum class Avis { PREFERE, NEUTRE, EVITE }
fun avis(b: Borne, r: Reseaux, pref: Map<String, String>): Avis {
    val g = b.reseaux.map { pref[r.groupe(it)] }
    return if ("avoid" in g) Avis.EVITE else if ("prefer" in g) Avis.PREFERE else Avis.NEUTRE
}
