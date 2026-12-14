package fr.lawatture.auto

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale

/** Annonces vocales : baissent la musique le temps de parler et sortent sur la voie « guidage » de la voiture. */
class Voix(ctx: Context) {
    /** 'tout', 'alertes' (hors tracé, étapes, arrivée) ou 'muet' : mêmes valeurs que sur le site. */
    var mode = "tout"
        set(v) { field = v; if (v == "muet") taire() }
    private val attributs = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
    private val audio = ctx.getSystemService(AudioManager::class.java)
    private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(attributs).build()
    private var prete = false
    private var attente: String? = null
    private var n = 0
    @Volatile private var dernier = ""
    private val tts: TextToSpeech = TextToSpeech(ctx) { etat -> if (etat == TextToSpeech.SUCCESS) preparer() }

    private fun preparer() {
        tts.setLanguage(Locale.FRANCE); tts.setAudioAttributes(attributs); tts.setSpeechRate(1.03f)
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String?) {}
            override fun onDone(id: String?) = rendre(id)
            @Deprecated("Remplacé par onError(id, code)") override fun onError(id: String?) = rendre(id)
            override fun onError(id: String?, code: Int) = rendre(id)
        })
        prete = true; attente?.let { parler(it) }; attente = null
    }
    private fun rendre(id: String?) { if (id == dernier) audio?.abandonAudioFocusRequest(focus) }      // pas si une autre annonce a pris la suite
    fun dire(texte: String, alerte: Boolean) {
        if (mode == "muet" || mode == "alertes" && !alerte) return
        if (prete) parler(texte) else attente = texte
    }
    private fun parler(t: String) {
        dernier = "lw${n++}"; audio?.requestAudioFocus(focus)
        if (tts.speak(t, TextToSpeech.QUEUE_FLUSH, Bundle(), dernier) != TextToSpeech.SUCCESS) audio?.abandonAudioFocusRequest(focus)
    }
    fun taire() { attente = null; if (prete) tts.stop(); audio?.abandonAudioFocusRequest(focus) }
}
