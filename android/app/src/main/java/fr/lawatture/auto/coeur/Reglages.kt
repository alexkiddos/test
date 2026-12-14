package fr.lawatture.auto.coeur

import org.json.JSONArray
import org.json.JSONObject

class Favori(val genre: String, val lieu: Lieu)
class TrajetEnregistre(val titre: String, val points: List<Triple<Lieu, Boolean, Boolean>>, val recharges: List<Triple<Double, Double, Int>>)

/** Réglages de l'appli web (clés localStorage « ve:* »), recopiés par MainActivity. Une clé illisible est ignorée. */
class Reglages(json: String?) {
    private val o = runCatching { JSONObject(json ?: "{}") }.getOrDefault(JSONObject())
    private fun brut(k: String): String? = o.optString("ve:$k", "").ifEmpty { null }
    private fun obj(k: String) = brut(k)?.let { runCatching { JSONObject(it) }.getOrNull() }
    private fun liste(k: String): List<JSONObject> = brut(k)?.let { runCatching { JSONArray(it) }.getOrNull() }?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) } }.orEmpty()
    private fun nombre(k: String, d: Double) = brut(k)?.toDoubleOrNull() ?: d
    private fun texte(k: String, d: String) = brut(k)?.trim('"') ?: d

    /** Bornes écartées sur le téléphone (« Ne plus proposer »). */
    val bornesEcartees: Set<String> = brut("chBan")?.let { runCatching { JSONArray(it) }.getOrNull() }?.let { a -> (0 until a.length()).map { a.optString(it, "") }.toSet() } ?: emptySet()
    private fun noms(a: JSONArray?) = a?.let { (0 until it.length()).map { i -> it.optString(i, "") }.filter { n -> n.isNotEmpty() } }.orEmpty()
    val filtre = obj("filters").let { f -> if (f == null) FiltreBornes() else FiltreBornes(f.optInt("speed", 0), f.optInt("minStalls", 0), noms(f.optJSONArray("nets")), f.optString("netMode", "only") == "exclude") }
    /** « Mes réseaux » : sélections enregistrées sur le téléphone. */
    val selections: List<Selection> = liste("netPresets").map { Selection(it.optString("name", "Sélection"), noms(it.optJSONArray("nets")), it.optString("mode", "only") == "exclude") }.filter { it.reseaux.isNotEmpty() }
    val avisReseaux: Map<String, String> = obj("netPref")?.let { p -> p.keys().asSequence().associateWith { p.optString(it, "") } }.orEmpty()
    val electrique = texte("mode", "nav") != "nav"
    val theme = texte("theme", "auto")
    val fond = texte("variant", "")
    val voix = texte("navVoice", "tout")
    val batterie = nombre("navSoc", 100.0)
    val temperature = nombre("temp", 15.0)
    val options = obj("plan").let { p -> OptionsTrajet(
        p?.optJSONArray("avoid")?.let { a -> (0 until a.length()).map { a.getString(it) }.toSet() } ?: emptySet(), p?.optInt("vmax", 0) ?: 0) }
    val favoris: List<Favori> = liste("bookmarks").mapNotNull { x -> lieu(x)?.let { Favori(x.optString("kind", "other"), it) } }
        .sortedBy { when (it.genre) { "home" -> 0; "work" -> 1; else -> 2 } }
    val recents: List<Lieu> = liste("history").mapNotNull(::lieu)
    val trajets: List<TrajetEnregistre> = liste("plans").mapNotNull { x ->
        val a = x.optJSONArray("pts") ?: return@mapNotNull null
        val p = (0 until a.length()).mapNotNull { i -> a.optJSONObject(i)?.let { q -> lieu(q)?.let { Triple(it, truthy(q, "via"), q.optString("kind") == "me") } } }
        val c = x.optJSONArray("ch") ?: JSONArray()
        if (p.size < 2) null else TrajetEnregistre(x.optString("title", "Trajet"), p, (0 until c.length()).map { i -> c.getJSONArray(i).let { Triple(it.getDouble(0), it.getDouble(1), it.optInt(2, 80)) } })
    }
    val vehicule: Vehicule = run {
        val cars = obj("cars"); val l = cars?.optJSONArray("list")
        val c = l?.let { a -> (0 until a.length()).map { a.getJSONObject(it) }.let { v -> v.find { it.optString("id") == cars.optString("active") } ?: v.firstOrNull() } }
        val wh = c?.optJSONObject("wh"); val cal = c?.optJSONObject("cal"); val cb = c?.optJSONArray("curve")
        val kw = c?.optDouble("kw", 100.0) ?: 100.0
        Vehicule(c?.optString("name") ?: "Ma voiture", c?.optDouble("kwh", 52.0) ?: 52.0,
            DEFAUT.mapValues { (k, d) -> wh?.optDouble(k, d) ?: d },
            if (cb != null && cb.length() == 11) List(11) { cb.getDouble(it) } else List(11) { i -> val x = i * 10
                Phrases.rond(kw * if (x <= 50) .95 else if (x <= 80) .95 - (x - 50) * .012 else maxOf(.15, .59 - (x - 80) * .022)).toDouble() },
            cal?.let { val e = it.optDouble("e", 0.0); if (e > 0) (it.optDouble("r", e) / e).coerceIn(.6, 1.6) else null } ?: 1.0)
    }
    val energie get() = Energie(vehicule, temperature, options.vmax)

    private fun truthy(q: JSONObject, k: String) = q.has(k) && !q.isNull(k) && q.opt(k).let { it != false && it != 0 && it != "" }
    private fun lieu(x: JSONObject): Lieu? {
        val lon = x.optDouble("lon", Double.NaN); val lat = x.optDouble("lat", Double.NaN)
        if (lon.isNaN() || lat.isNaN()) return null
        fun t(k: String) = if (x.isNull(k)) "" else x.optString(k, "")
        return Lieu(t("name").ifEmpty { t("label") }.ifEmpty { "Lieu" }, t("label"), lon, lat)
    }
    private companion object {
        val DEFAUT = mapOf("cityC" to 160.0, "hwyC" to 220.0, "combC" to 190.0, "cityM" to 110.0, "hwyM" to 170.0, "combM" to 140.0)
    }
}
