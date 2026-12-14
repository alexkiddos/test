package fr.lawatture.auto

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.car.app.notification.CarAppExtender
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import fr.lawatture.auto.coeur.Etat
import fr.lawatture.auto.coeur.Phrases
import fr.lawatture.auto.voiture.Modeles
import fr.lawatture.auto.voiture.Picto

/**
 * Service au premier plan : sans lui, Android considère l'appli en arrière-plan (elle n'est pas à l'écran du téléphone)
 * et coupe le GPS. Sa notification porte la prochaine manœuvre.
 */
class ServiceGuidage : Service() {
    override fun onBind(i: Intent?): IBinder? = null
    override fun onCreate() { super.onCreate(); Moteur.init(this); canal(this) }
    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        try {
            ServiceCompat.startForeground(this, ID, notification(this, Moteur.etat), if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0)
            enCours = true
        } catch (e: RuntimeException) { Log.w("LaWatture", "Service au premier plan refusé : position moins fiable", e); stopSelf() }
        return START_NOT_STICKY
    }
    override fun onDestroy() { enCours = false; super.onDestroy() }

    companion object {
        private const val ID = 1
        private const val CANAL = "guidage"
        private var enCours = false
        private var affichee = ""
        fun demarrer(c: Context) {
            runCatching { c.startForegroundService(Intent(c, ServiceGuidage::class.java)) }
                .onFailure { Log.w("LaWatture", "Démarrage du service refusé", it) }
        }
        fun arreter(c: Context) { affichee = ""; c.stopService(Intent(c, ServiceGuidage::class.java)) }
        /** Redessinée seulement quand la manœuvre change : pas de notification à chaque position. */
        fun actualiser(e: Etat) {
            val cle = "${e.consigne?.k}/${e.perdu}/${e.arrive}/${e.consigne?.let(Phrases::route)}"
            if (!enCours || cle == affichee) return
            affichee = cle; val c = contexte ?: return
            try { NotificationManagerCompat.from(c).notify(ID, notification(c, e)) } catch (_: SecurityException) { /* notifications refusées : le guidage continue */ }
        }
        private var contexte: Context? = null
        private fun canal(c: Context) {
            contexte = c.applicationContext
            c.getSystemService(NotificationManager::class.java)?.createNotificationChannel(NotificationChannel(CANAL, c.getString(R.string.canal_guidage), NotificationManager.IMPORTANCE_LOW))
        }
        private fun notification(c: Context, e: Etat?): Notification {
            val x = e?.consigne
            val titre = when { e == null -> c.getString(R.string.app_name); e.arrive -> "Vous êtes arrivé"; e.perdu != null -> "Hors du tracé"; x != null -> Phrases.majuscule(Phrases.phrase(x)); else -> "Guidage en cours" }
            val texte = if (e == null) "Connectée à la voiture" else "${e.prochain.nom} · ${Modeles.duree(e.prochainT)}"
            val ouvrir = PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
            val b = NotificationCompat.Builder(c, CANAL).setSmallIcon(R.drawable.ic_fleche).setContentTitle(titre).setContentText(texte)
                .setContentIntent(ouvrir).setOngoing(true).setOnlyAlertOnce(true).setCategory(NotificationCompat.CATEGORY_NAVIGATION)
            if (x != null && !e.arrive && e.perdu == null) b.setLargeIcon(Picto.bitmap(x, 128))
            return b.extend(CarAppExtender.Builder().setImportance(NotificationManagerCompat.IMPORTANCE_LOW).build()).build()
        }
    }
}
