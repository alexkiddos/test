package fr.lawatture.auto

import androidx.car.app.CarContext
import androidx.car.app.navigation.NavigationManager
import androidx.car.app.navigation.NavigationManagerCallback
import fr.lawatture.auto.voiture.Modeles

/**
 * Lien avec l'ordinateur de bord : annonce à la voiture qu'un guidage est en cours et lui envoie la prochaine manœuvre.
 * C'est ce qu'affichent les combinés qui n'acceptent pas de carte, et les affichages tête haute.
 * C'est aussi navigationStarted() qui donne à l'appli l'écran du combiné.
 */
object Trajet : Moteur.Ecouteur {
    private class Lien(val ctx: CarContext, val combine: Boolean)
    private val liens = ArrayList<Lien>()
    private var actif: Lien? = null

    fun attacher(ctx: CarContext, combine: Boolean) {
        liens += Lien(ctx, combine); Moteur.abonner(this)
        val nm = ctx.getCarService(NavigationManager::class.java)
        nm.setNavigationManagerCallback(object : NavigationManagerCallback {
            override fun onStopNavigation() = Moteur.arreter()          // une autre appli prend le guidage
            override fun onAutoDriveEnabled() = Moteur.simuler()
        })
        if (Moteur.guidage != null) debut()
    }
    fun detacher(ctx: CarContext) {
        val l = liens.find { it.ctx === ctx } ?: return
        liens -= l
        if (actif === l) { terminer(l); actif = null; if (Moteur.guidage != null) debut() }      // l'autre écran prend le relais
        runCatching { ctx.getCarService(NavigationManager::class.java).clearNavigationManagerCallback() }
        if (liens.isEmpty()) Moteur.desabonner(this)
    }
    /** Le lien de l'écran central de préférence, celui du combiné s'il est seul. */
    fun debut() {
        val l = liens.find { !it.combine } ?: liens.firstOrNull() ?: return
        if (actif === l) return
        actif?.let(::terminer); actif = l
        runCatching { l.ctx.getCarService(NavigationManager::class.java).navigationStarted() }.onFailure { actif = null }
        etatChange()
    }
    fun fin() { actif?.let(::terminer); actif = null }
    private fun terminer(l: Lien) { runCatching { l.ctx.getCarService(NavigationManager::class.java).navigationEnded() } }

    override fun etatChange() {
        val l = actif ?: return; val e = Moteur.etat ?: return
        runCatching { l.ctx.getCarService(NavigationManager::class.java).updateTrip(Modeles.trajet(e, Moteur.calcul)) }
        ServiceGuidage.actualiser(e)
    }
}
