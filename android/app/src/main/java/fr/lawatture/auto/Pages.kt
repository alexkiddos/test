package fr.lawatture.auto

import android.content.Context
import android.webkit.ServiceWorkerClient
import android.webkit.ServiceWorkerController
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader

/**
 * Le site est livré dans l'application et servi sous sa propre adresse : les serveurs le reconnaissent, et le téléphone
 * et la voiture partagent les mêmes réglages.
 */
object Pages {
    private const val HOTE = "alexkiddos.github.io"
    const val SITE = "https://$HOTE/LaWatture/"
    const val CARTE = "${SITE}auto/carte.html?role="

    private fun chargeur(c: Context) = WebViewAssetLoader.Builder().setDomain(HOTE).addPathHandler("/LaWatture/", WebViewAssetLoader.AssetsPathHandler(c)).build()

    open class Client(c: Context) : WebViewClient() {
        private val local = chargeur(c.applicationContext)
        override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? = local.shouldInterceptRequest(r.url)
    }
    /** Pas de service worker ici : il servirait le site en ligne à la place des fichiers livrés avec l'application. */
    fun sansServiceWorker() = ServiceWorkerController.getInstance().setServiceWorkerClient(object : ServiceWorkerClient() {
        override fun shouldInterceptRequest(r: WebResourceRequest) = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), "".byteInputStream())
    })
}
