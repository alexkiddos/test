package fr.lawatture.auto.coeur

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

data class Lieu(val nom: String, val detail: String, val lon: Double, val lat: Double) { val ll get() = LL(lon, lat) }
data class OptionsTrajet(val eviter: Set<String> = emptySet(), val vmax: Int = 0)
/** Point demandé ; passage = point de passage sans arrêt. */
data class Demande(val lon: Double, val lat: Double, val passage: Boolean = false)
class Variante(val id: String, val chemin: Chemin)

/** Lecture des réponses, séparée du réseau pour être testée sans lui. */
object Lecture {
    private fun JSONArray.ll(i: Int) = getJSONArray(i).let { LL(it.getDouble(0), it.getDouble(1)) }
    private fun coords(o: JSONObject?) = o?.optJSONArray("coordinates")?.let { a -> List(a.length()) { a.ll(it) } }.orEmpty()
    private fun texte(o: JSONObject, k: String) = if (o.isNull(k)) "" else o.optString(k, "")
    fun chemin(p: JSONObject): Chemin {
        val ins = p.optJSONArray("instructions") ?: JSONArray()
        val det = p.optJSONObject("details"); val details = HashMap<String, List<Detail>>()
        for (k in listOf("street_ref", "toll", "max_speed")) det?.optJSONArray(k)?.let { a ->
            details[k] = List(a.length()) { i -> a.getJSONArray(i).let { Detail(it.getInt(0), it.getInt(1), if (it.isNull(2)) "" else it.get(2).toString()) } } }
        return Chemin(coords(p.getJSONObject("points")), p.optDouble("distance", 0.0), p.optDouble("time", 0.0),
            List(ins.length()) { i -> ins.getJSONObject(i).let { x -> val v = x.getJSONArray("interval")
                ConsigneBrute(x.getInt("sign"), texte(x, "street_name"), texte(x, "street_ref"), x.optInt("exit_number", 0), v.getInt(0), v.getInt(1), x.optDouble("distance", 0.0), x.optDouble("time", 0.0)) } },
            coords(p.optJSONObject("snapped_waypoints")), details)
    }
    /** stations.json : { v, nets, rows: [[lon, lat, kw, points, [réseaux]], …] } ; le rang sert d'identifiant. */
    fun bornes(j: JSONObject): List<Borne> {
        val nets = j.getJSONArray("nets"); val rows = j.getJSONArray("rows")
        return List(rows.length()) { i -> val r = rows.getJSONArray(i); val k = r.getJSONArray(4)
            Borne(i, r.getDouble(0), r.getDouble(1), r.optDouble(2, 0.0), r.optInt(3, 0), List(k.length()) { nets.getString(k.getInt(it)) }) }
    }
    /** status.json : [rang, libres, renseignés, âge en minutes] ; plus de 7 jours = sans donnée, comme sur le site. */
    fun dispo(j: JSONObject, b: List<Borne>) {
        b.forEach { it.libres = null; it.suivis = 0 }
        val s = j.getJSONArray("s")
        for (i in 0 until s.length()) { val r = s.getJSONArray(i); val x = b.getOrNull(r.getInt(0)) ?: continue
            if (r.getInt(2) > 0 && r.optInt(3, 0) <= 7 * 1440) { x.libres = r.getInt(1); x.suivis = r.getInt(2) } }
    }
    fun details(j: JSONObject, b: List<Borne>) {
        val cols = j.getJSONArray("cols"); val ix = (0 until cols.length()).associateBy { cols.getString(it) }; val rows = j.getJSONArray("rows")
        for (i in 0 until rows.length()) { val r = rows.getJSONArray(i); val x = b.getOrNull(r.getInt(ix.getValue("i"))) ?: continue
            x.lieu = r.optString(ix.getValue("site"), ""); x.adresse = r.optString(ix.getValue("addr"), "") }
    }
}

/** Accès réseau. Toutes ces fonctions bloquent : à appeler hors du fil principal. */
class Api {
    private val gh = "https://api.lawatture.fr/route"
    private val data = "https://raw.githubusercontent.com/alexkiddos/LaWatture/data/"

    private fun ouvrir(url: String, corps: String? = null): String {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 10000; c.readTimeout = 25000
            c.setRequestProperty("User-Agent", "LaWatture-AndroidAuto")
            if (corps != null) {
                c.requestMethod = "POST"; c.doOutput = true; c.setRequestProperty("Content-Type", "application/json")
                c.outputStream.use { it.write(corps.toByteArray()) }
            }
            if (c.responseCode !in 200..299) {
                val e = c.errorStream?.bufferedReader()?.use { it.readText() }.orEmpty()
                throw IOException(runCatching { JSONObject(e).getString("message") }.getOrDefault("réponse du serveur ${c.responseCode}"))
            }
            return c.inputStream.bufferedReader().use { it.readText() }
        } finally { c.disconnect() }
    }

    fun chercher(q: String, centre: LL?): List<Lieu> {
        val c = centre ?: LL(2.4, 46.6); val t = URLEncoder.encode(q, "UTF-8")
        fun lire(u: String, f: (JSONObject) -> Pair<String, String>): List<Lieu> {
            val a = JSONObject(ouvrir(u)).optJSONArray("features") ?: JSONArray()
            return List(a.length()) { i -> val x = a.getJSONObject(i); val g = x.getJSONObject("geometry").getJSONArray("coordinates")
                val (n, d) = f(x.getJSONObject("properties")); Lieu(n, d, g.getDouble(0), g.getDouble(1)) }
        }
        return try {
            lire("https://photon.komoot.io/api/?q=$t&bbox=-5.2,41.3,9.6,51.1&lat=${c.lat}&lon=${c.lon}&lang=fr&limit=7") { p ->
                val ville = p.optString("city").ifEmpty { p.optString("town") }.ifEmpty { p.optString("village") }
                var nom = p.optString("name").ifEmpty { p.optString("street") }
                if (p.has("housenumber") && p.has("street") && !p.has("name")) nom = p.optString("housenumber") + " " + p.optString("street")
                if (nom.isEmpty()) nom = ville
                nom to listOf(if (ville != nom) ville else "", p.optString("postcode")).filter { it.isNotEmpty() }.joinToString(" ")
            }
        } catch (e: Exception) {
            lire("https://data.geopf.fr/geocodage/search?q=$t&lat=${c.lat}&lon=${c.lon}&limit=7") { p ->
                p.optString("name").ifEmpty { p.optString("label") } to listOf(p.optString("postcode"), p.optString("city")).filter { it.isNotEmpty() }.joinToString(" ") }
        }
    }

    private fun regle(si: String, vararg v: Pair<String, Any>) = JSONObject().put("if", si).apply { v.forEach { put(it.first, it.second) } }
    private fun requete(pts: List<Demande>, o: OptionsTrajet, variante: String, details: List<String>): JSONObject {
        val prio = JSONArray(); val vit = JSONArray()
        if ("tolls" in o.eviter || variante == "eco") prio.put(regle("toll == ALL", "multiply_by" to if (variante == "eco") "0.02" else "0.1"))
        if ("highways" in o.eviter) prio.put(regle("road_class == MOTORWAY", "multiply_by" to "0.1"))
        if ("ferries" in o.eviter) prio.put(regle("road_environment == FERRY", "multiply_by" to "0"))
        if (o.vmax > 0) vit.put(regle("true", "limit_to" to o.vmax.toString()))
        val cm = JSONObject()
        if (prio.length() > 0) cm.put("priority", prio)
        if (vit.length() > 0) cm.put("speed", vit)
        if (variante == "court") cm.put("distance_influence", 200)
        val p = JSONObject().put("points", JSONArray(pts.map { JSONArray(listOf(it.lon, it.lat)) })).put("profile", "car")
            .put("points_encoded", false).put("instructions", true).put("locale", "fr").put("elevation", false).put("details", JSONArray(details))
        if (cm.length() > 0) p.put("custom_model", cm).put("ch.disable", true)
        if (pts.drop(1).dropLast(1).any { it.passage }) p.put("pass_through", true).put("ch.disable", true)
        if (variante == "autres") p.put("algorithm", "alternative_route").put("alternative_route.max_paths", 3)
            .put("alternative_route.max_weight_factor", 1.6).put("alternative_route.max_share_factor", 0.75)
        return p
    }
    private val complets = listOf("street_ref", "toll", "max_speed")
    private fun chemins(p: JSONObject): List<Chemin> {
        val a = JSONObject(ouvrir(gh, p.toString())).optJSONArray("paths") ?: JSONArray()
        if (a.length() == 0) throw IOException("Impossible de calculer l'itinéraire.")
        return List(a.length()) { Lecture.chemin(a.getJSONObject(it)) }
    }

    /** Variantes triées par durée, doublons retirés (1 % en distance et 1,5 min), 3 au plus, comme sur le site. */
    fun variantes(pts: List<Demande>, o: OptionsTrajet): List<Variante> {
        val ids = buildList { add("rapide"); if ("tolls" !in o.eviter) add("eco"); add("court"); if (pts.size == 2) add("autres") }
        val ex = java.util.concurrent.Executors.newFixedThreadPool(ids.size)
        try {
            var erreur: Throwable? = null
            val tout = ids.map { id -> id to ex.submit<List<Chemin>> {
                try { chemins(requete(pts, o, id, complets)) }
                catch (e: IOException) { if (id == "autres") chemins(requete(pts, o, id, complets).put("ch.disable", true)) else chemins(requete(pts, o, id, complets.take(2))) }
            } }.flatMap { (id, f) -> try { f.get().let { l -> if (id == "autres") l.drop(1) else l.take(1) }.map { Variante(id, it) } } catch (e: java.util.concurrent.ExecutionException) { erreur = e.cause; emptyList() } }
            if (tout.isEmpty()) throw erreur ?: IOException("Impossible de calculer l'itinéraire.")
            return tri(tout)
        } finally { ex.shutdown() }
    }
    fun tri(l: List<Variante>) = l.sortedBy { it.chemin.temps }.fold(listOf<Variante>()) { r, v ->
        if (r.any { Math.abs(it.chemin.distance - v.chemin.distance) < it.chemin.distance * .01 && Math.abs(it.chemin.temps - v.chemin.temps) < 90000 }) r else r + v }.take(3)

    /** Un seul tracé, avec le cap au départ (et à l'arrivée) pour éviter les demi-tours. */
    fun depuis(pts: List<Demande>, caps: List<Double?>, o: OptionsTrajet): Chemin {
        val base = requete(pts, o, "rapide", complets).put("ch.disable", true)
        if (caps.any { it != null }) try {
            val h = JSONArray(); pts.indices.forEach { i -> val c = caps.getOrNull(i); if (c != null) h.put(Phrases.rond(c) % 360) else h.put("NaN") }
            return chemins(JSONObject(base.toString()).put("headings", h).put("heading_penalty", 300)).first()
        } catch (_: IOException) { /* caps refusés par le serveur : second essai sans eux */ }
        return chemins(base).first()
    }

    fun bornes(): Pair<String, List<Borne>> = JSONObject(ouvrir(data + "stations.json")).let { it.getString("v") to Lecture.bornes(it) }
    fun dispo(v: String, b: List<Borne>): Boolean { val j = JSONObject(ouvrir(data + "status.json")); if (j.getString("v") != v) return false; Lecture.dispo(j, b); return true }
    fun details(v: String, tuile: String, b: List<Borne>) { val j = JSONObject(ouvrir(data + "details/$tuile.json")); if (j.getString("v") == v) Lecture.details(j, b) }
}
