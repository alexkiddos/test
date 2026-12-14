package fr.lawatture.auto.voiture

import android.annotation.SuppressLint
import android.app.Presentation
import android.graphics.Color
import android.graphics.Rect
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.util.Log
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import androidx.car.app.AppManager
import androidx.car.app.CarContext
import androidx.car.app.SurfaceCallback
import androidx.car.app.SurfaceContainer
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import fr.lawatture.auto.Moteur
import fr.lawatture.auto.Pages
import fr.lawatture.auto.coeur.Phrases
import fr.lawatture.auto.coeur.Position
import fr.lawatture.auto.coeur.Trace
import org.json.JSONArray
import org.json.JSONObject

/**
 * La carte d'un écran de la voiture. Android Auto prête une surface vide ; on y branche un écran virtuel, dans lequel
 * une page web (assets/auto/carte.html) dessine la carte avec les styles et le moteur du site.
 * Un exemplaire par écran : central et combiné.
 */
class EcranCarte(private val car: CarContext, private val combine: Boolean, vie: Lifecycle) : SurfaceCallback, DefaultLifecycleObserver, Moteur.Ecouteur {
    private var virtuel: VirtualDisplay? = null
    private var fenetre: Presentation? = null
    private var page: WebView? = null
    private var pret = false
    private var surface: SurfaceContainer? = null
    private var visible: Rect? = null
    private var traceEnvoye: Trace? = null

    init { vie.addObserver(this); car.getCarService(AppManager::class.java).setSurfaceCallback(this); Moteur.abonner(this) }
    override fun onDestroy(owner: LifecycleOwner) { Moteur.desabonner(this); fermer() }

    override fun onSurfaceAvailable(c: SurfaceContainer) { fermer(); surface = c; ouvrir() }
    override fun onSurfaceDestroyed(c: SurfaceContainer) { fermer(); surface = null }
    override fun onVisibleAreaChanged(r: Rect) { visible = Rect(r); zone() }
    override fun onScroll(dx: Float, dy: Float) { if (!combine) js("LW.glisser($dx,$dy)") }
    override fun onFling(vx: Float, vy: Float) {}
    override fun onScale(x: Float, y: Float, f: Float) { if (!combine) js("LW.echelle($x,$y,$f)") }

    private fun ouvrir() {
        val c = surface ?: return; val s = c.surface ?: return
        if (c.width <= 0 || c.height <= 0) return
        val dm = car.getSystemService(DisplayManager::class.java) ?: return
        val v = dm.createVirtualDisplay(if (combine) "LaWatture-combine" else "LaWatture-central", c.width, c.height, c.dpi, s, DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY) ?: return
        virtuel = v
        val p = Presentation(car, v.display); val w = creerPage(p)
        p.setContentView(w)
        try { p.show() } catch (e: RuntimeException) { Log.e("LaWatture", "Carte impossible à afficher", e); fermer(); return }
        fenetre = p; page = w
        w.loadUrl(Pages.CARTE + if (combine) "combine" else "central")
    }
    @SuppressLint("SetJavaScriptEnabled")          // page et scripts livrés avec l'application
    private fun creerPage(p: Presentation) = WebView(p.context).apply {
        settings.javaScriptEnabled = true
        setBackgroundColor(if (combine) Color.rgb(41, 104, 104) else Color.rgb(215, 231, 196))
        isVerticalScrollBarEnabled = false; isHorizontalScrollBarEnabled = false
        webViewClient = object : Pages.Client(p.context) {
            override fun onPageFinished(v: WebView, url: String) { if (v === page) { pret = true; toutEnvoyer() } }
            // carte fermée par le système (mémoire) : on la rouvre, le guidage n'a pas été interrompu
            override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean { if (v === page) v.post { fermer(); ouvrir() }; return true }
        }
    }
    private fun fermer() {
        pret = false; traceEnvoye = null
        page?.destroy(); page = null
        runCatching { fenetre?.dismiss() }; fenetre = null
        virtuel?.release(); virtuel = null
    }

    /* ----- application → page ----- */
    fun js(code: String) { if (pret) page?.evaluateJavascript("$code;", null) }
    private fun toutEnvoyer() { theme(); zone(); carteChange(); bornesChange(); Moteur.derniere?.let(::position) }
    fun theme() {
        val nuit = when (Moteur.theme) { "night" -> true; "day" -> false; else -> car.isDarkMode }
        js("LW.theme($nuit,${JSONObject.quote(Moteur.fondCarte)})")
    }
    override fun styleChange() = theme()
    override fun bornesChange() { if (!combine) js("LW.semis(${bornes(Moteur.bornesFond)})") }
    private fun bornes(l: List<fr.lawatture.auto.coeur.Borne>) = JSONArray(l.map { JSONObject().put("lon", it.lon).put("lat", it.lat).put("e", it.etat) })
    private fun zone() { val c = surface ?: return; val r = visible ?: return
        if (!r.isEmpty) js("LW.zone(${r.left},${r.top},${c.width - r.right},${c.height - r.bottom})") }

    override fun position(f: Position) {
        js("LW.fix(${f.lon},${f.lat},${f.precision},${f.vitesse ?: "null"},${f.cap ?: "null"},${f.t})")
        val e = Moteur.etat
        if (!combine && e != null) js("LW.vitesse(${Phrases.rond(e.vitesse * 3.6)},${e.limite})")
    }
    override fun carteChange() {
        if (!pret) return
        val g = Moteur.guidage
        if (g != null) {
            if (traceEnvoye !== g.trace) { traceEnvoye = g.trace; js("LW.trajet(${json(g.trace)},${g.s})") }
            js("LW.vue(${if (Moteur.apercu && !combine) "'trajet'" else "'suivi'"})")
            return
        }
        if (traceEnvoye != null) { traceEnvoye = null; js("LW.fin()") }
        if (combine) return
        js("LW.bornes(${bornes(Moteur.bornesAffichees)})")
        js("LW.variantes(${JSONArray(Moteur.variantes.mapIndexed { i, v -> JSONObject().put("c", coords(v.chemin.coords)).put("choisi", i == Moteur.choisie).put("arrets", arrets(Moteur.arretsApercu)) })})")
    }
    private fun coords(l: List<fr.lawatture.auto.coeur.LL>) = JSONArray(l.map { JSONArray(listOf(it.lon, it.lat)) })
    private fun arrets(l: List<fr.lawatture.auto.coeur.Arret>) = JSONArray(l.map { JSONObject().put("name", it.nom).put("lon", it.lon).put("lat", it.lat).put("ci", it.ci.takeIf { i -> i >= 0 } ?: JSONObject.NULL).put("final", it.final).put("recharge", it.recharge) })
    /** Tracé au format de GraphHopper, celui que lit js/guidage.js. */
    private fun json(r: Trace): JSONObject = JSONObject().put("coords", coords(r.c)).put("temps", r.temps * 1000).put("arrets", arrets(r.arrets))
        .put("consignes", JSONArray(r.chemin.consignes.map { JSONObject().put("sign", it.sign).put("street_name", it.rue).put("street_ref", it.ref).put("exit_number", it.sortie)
            .put("interval", JSONArray(listOf(it.a, it.b))).put("distance", it.distance).put("time", it.temps) }))
        .put("details", JSONObject())
}
