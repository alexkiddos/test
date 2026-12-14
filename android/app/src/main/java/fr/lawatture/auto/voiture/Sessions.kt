package fr.lawatture.auto.voiture

import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.res.Configuration
import androidx.car.app.CarAppService
import androidx.car.app.CarContext
import androidx.car.app.Screen
import androidx.car.app.ScreenManager
import androidx.car.app.Session
import androidx.car.app.SessionInfo
import androidx.car.app.hardware.CarHardwareManager
import androidx.car.app.hardware.common.CarValue
import androidx.car.app.hardware.common.OnCarDataAvailableListener
import androidx.car.app.hardware.info.EnergyLevel
import androidx.car.app.validation.HostValidator
import androidx.core.content.ContextCompat
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import fr.lawatture.auto.Moteur
import fr.lawatture.auto.Trajet

/** Point d'entrée d'Android Auto. La voiture ouvre une session par écran : central, et combiné s'il accepte une carte. */
class ServiceVoiture : CarAppService() {
    override fun createHostValidator(): HostValidator =
        if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) HostValidator.ALLOW_ALL_HOSTS_VALIDATOR
        else HostValidator.Builder(applicationContext).addAllowedHosts(androidx.car.app.R.array.hosts_allowlist_sample).build()

    override fun onCreateSession(info: SessionInfo): Session =
        if (info.displayType == SessionInfo.DISPLAY_TYPE_CLUSTER) SessionCombine() else SessionCentrale()
    @Deprecated("Anciennes versions d'Android Auto : écran central seulement")
    override fun onCreateSession(): Session = SessionCentrale()
}

/** Partie commune : position, lien avec l'ordinateur de bord et carte, rendus à la fermeture de l'écran. */
abstract class SessionCarte(private val combine: Boolean) : Session() {
    protected lateinit var carte: EcranCarte; private set
    protected fun ouvrir() {
        val car = carContext
        Moteur.init(car); carte = EcranCarte(car, combine, lifecycle)
        Moteur.ouvrirPosition(); Trajet.attacher(car, combine)
        lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onDestroy(owner: LifecycleOwner) { Trajet.detacher(car); Moteur.fermerPosition() }
        })
    }
    override fun onCarConfigurationChanged(c: Configuration) { if (::carte.isInitialized) carte.theme() }
}

class SessionCentrale : SessionCarte(combine = false) {
    override fun onCreateScreen(i: Intent): Screen {
        ouvrir(); batterieVoiture()
        val accueil = AccueilEcran(carContext, carte)
        val sm = carContext.getCarService(ScreenManager::class.java)
        if (Moteur.guidage != null) { sm.push(accueil); return GuidageEcran(carContext, carte) }      // guidage déjà lancé : on y revient directement
        val but = Destination.lire(i) ?: return accueil
        sm.push(accueil); return but.ecran(carContext, carte)
    }
    /** « Aller à … » depuis l'assistant vocal ou une autre appli. */
    override fun onNewIntent(i: Intent) {
        val but = Destination.lire(i) ?: return
        Moteur.arreter(); val sm = carContext.getCarService(ScreenManager::class.java); sm.popToRoot(); sm.push(but.ecran(carContext, carte))
    }
    /** Niveau réel de la batterie, si la voiture le transmet et si la permission est accordée. Sinon : niveau réglé, moins la consommation. */
    private fun batterieVoiture() {
        if (carContext.carAppApiLevel < 3 || !Moteur.reglages.electrique) return
        runCatching {
            val info = carContext.getCarService(CarHardwareManager::class.java).carInfo
            val l = OnCarDataAvailableListener<EnergyLevel> { e -> val p = e.batteryPercent; val v = p.value; if (p.status == CarValue.STATUS_SUCCESS && v != null && v > 0) Moteur.fixerBatterie(v.toDouble(), voiture = true) }
            info.addEnergyLevelListener(ContextCompat.getMainExecutor(carContext), l)
            lifecycle.addObserver(object : DefaultLifecycleObserver { override fun onDestroy(owner: LifecycleOwner) { runCatching { info.removeEnergyLevelListener(l) } } })
        }
    }
}

/** Écran derrière le volant : la carte et le tracé, sans bouton ni saisie. */
class SessionCombine : SessionCarte(combine = true) {
    override fun onCreateScreen(i: Intent): Screen { ouvrir(); return CombineEcran(carContext) }
}
