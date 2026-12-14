package fr.lawatture.auto

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.webkit.GeolocationPermissions
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import fr.lawatture.auto.voiture.Destination
import org.json.JSONObject
import org.json.JSONTokener

/** Sur le téléphone : le site complet. On y prépare trajets, favoris et véhicule ; la voiture les retrouve. */
class MainActivity : ComponentActivity() {
    private lateinit var page: WebView
    private var chargee = false
    private var geo: Pair<String, GeolocationPermissions.Callback>? = null
    private val permissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        geo?.let { (o, c) -> c.invoke(o, Moteur.autorise(), false) }; geo = null; Moteur.ecouter()
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(b: Bundle?) {
        super.onCreate(b); Moteur.init(this); Pages.sansServiceWorker()
        page = WebView(this).apply {
            settings.javaScriptEnabled = true; settings.domStorageEnabled = true; settings.mediaPlaybackRequiresUserGesture = false
            webViewClient = object : Pages.Client(this@MainActivity) {
                override fun onPageFinished(v: WebView, url: String) { copierReglages(); chargee = true; chercher(intent) }
                override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                    if (r.url.toString().startsWith(Pages.SITE)) return false
                    try { startActivity(Intent(Intent.ACTION_VIEW, r.url)) } catch (_: ActivityNotFoundException) {}
                    return true
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onGeolocationPermissionsShowPrompt(origine: String, c: GeolocationPermissions.Callback) {
                    if (Moteur.autorise()) return c.invoke(origine, true, false)
                    geo = origine to c; demander()
                }
            }
        }
        // marges posées sur un cadre : une WebView ignore les siennes
        val cadre = FrameLayout(this); cadre.addView(page); setContentView(cadre)
        ViewCompat.setOnApplyWindowInsetsListener(cadre) { v, i -> val s = i.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(s.left, s.top, s.right, s.bottom); WindowInsetsCompat.CONSUMED }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) { override fun handleOnBackPressed() { if (page.canGoBack()) page.goBack() else moveTaskToBack(true) } })
        page.loadUrl(Pages.SITE + "index.html")
        if (!Moteur.autorise()) demander()
    }
    private fun demander() = permissions.launch(buildList { add(Manifest.permission.ACCESS_FINE_LOCATION); add(Manifest.permission.ACCESS_COARSE_LOCATION); if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS) }.toTypedArray())
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); setIntent(i); if (chargee) chercher(i) }
    /** « Ouvrir avec LaWatture » depuis une autre appli : l'adresse est placée dans la recherche du site. */
    private fun chercher(i: Intent?) {
        val d = Destination.lire(i) ?: return; setIntent(Intent())
        val t = d.lieu?.let { if (it.nom != "Destination") it.nom else "${it.lat}, ${it.lon}" } ?: d.recherche
        page.evaluateJavascript("(q=>{q.focus();q.value=${JSONObject.quote(t)};q.dispatchEvent(new Event('input',{bubbles:true}))})(document.querySelector('#q'))", null)
    }
    override fun onPause() { copierReglages(); super.onPause() }
    override fun onDestroy() { page.destroy(); super.onDestroy() }

    /** Recopie les réglages « ve:* » du site pour la voiture. evaluateJavascript rend une chaîne JSON, d'où la double lecture. */
    private fun copierReglages() = page.evaluateJavascript("JSON.stringify(Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.startsWith('ve:'))))") { r ->
        (runCatching { JSONTokener(r).nextValue() }.getOrNull() as? String)?.let { if (it.length > 2) Moteur.synchroniser(it) }
    }
}
