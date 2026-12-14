package fr.lawatture.auto.voiture

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import fr.lawatture.auto.coeur.Consigne
import fr.lawatture.auto.coeur.Geo
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sign
import kotlin.math.sin

/** Pictogrammes de manœuvre du site (iconSvg de guidage.js), dessinés selon l'angle réel du virage. Repère de 24 × 24. */
object Picto {
    private val cache = object : LinkedHashMap<String, Bitmap>(16, .75f, true) {
        override fun removeEldestEntry(e: MutableMap.MutableEntry<String, Bitmap>?) = size > 12
    }
    fun bitmap(x: Consigne, px: Int): Bitmap = cache.getOrPut("${x.genre}/${x.sign}/${x.delta.toInt()}/$px") { dessiner(x, px) }

    private fun dessiner(x: Consigne, px: Int): Bitmap {
        val b = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888); val c = Canvas(b); val e = px / 26f
        c.scale(e, e); c.translate(1f, 1f)
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 2.4f; color = Color.WHITE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
        fun trait(vararg v: Double, voile: Boolean = false) { val t = Path(); t.moveTo(v[0].toFloat(), v[1].toFloat())
            for (i in 2 until v.size step 2) t.lineTo(v[i].toFloat(), v[i + 1].toFloat()); p.alpha = if (voile) 100 else 255; c.drawPath(t, p); p.alpha = 255 }
        fun pointe(px0: Double, py: Double, dir: Double) {
            fun q(a: Double) = Pair(px0 + 4.2 * sin((dir + a) * Geo.RAD), py - 4.2 * cos((dir + a) * Geo.RAD))
            val (a1, b1) = q(145.0); val (a2, b2) = q(-145.0); trait(a1, b1, px0, py, a2, b2)
        }
        fun fleche(deg: Double) {
            val a = abs(deg); val sg = if (deg == 0.0) 1.0 else sign(deg)
            val x0 = 12 - sg * (if (a > 100) 4.5 else if (a > 45) 3.0 else if (a > 10) 1.5 else 0.0); val y0 = if (a > 100) 7.5 else if (a > 45) 10.0 else 11.5
            val l = if (a > 100) 10.0 else if (a > 45) 9.0 else 8.0; val x1 = x0 + l * sin(deg * Geo.RAD); val y1 = y0 - l * cos(deg * Geo.RAD)
            trait(x0, 22.0, x0, y0, x1, y1); pointe(x1, y1, deg)
        }
        val d = x.delta
        when (x.genre) {
            "flag" -> { trait(6.0, 21.0, 6.0, 4.0); trait(6.0, 4.0, 17.0, 4.0, 15.0, 8.0, 17.0, 12.0, 6.0, 12.0) }
            "stop" -> { val t = Path().apply { moveTo(12f, 21f); cubicTo(12f, 21f, 6f, 15.5f, 6f, 10f); arcTo(6f, 4f, 18f, 16f, 180f, 180f, false); cubicTo(18f, 15.5f, 12f, 21f, 12f, 21f); close() }
                c.drawPath(t, p); c.drawCircle(12f, 10f, 2.2f, p) }
            "uturn" -> { val droite = d > 0 || x.sign == 8; val g = if (droite) 8f else 16f; val h = if (droite) 16f else 8f
                val t = Path().apply { moveTo(g, 22f); lineTo(g, 10f); if (droite) arcTo(8f, 6f, 16f, 14f, 180f, 180f, false) else arcTo(8f, 6f, 16f, 14f, 0f, -180f, false); lineTo(h, 18f) }
                c.drawPath(t, p); pointe(h.toDouble(), 18.0, 180.0) }
            "keep-right", "keep-left" -> { val r = if (x.genre == "keep-right") 1 else -1
                trait(12.0, 22.0, 12.0, 15.0); trait(12.0, 15.0, 12.0 - r * 5, 6.0, voile = true); trait(12.0, 15.0, 12.0 + r * 5, 6.0); pointe(12.0 + r * 5, 6.0, r * 29.0) }
            "roundabout" -> { val s = d.coerceIn(-145.0, 145.0) * Geo.RAD
                c.drawCircle(12f, 10.5f, 5f, p); trait(12.0, 23.0, 12.0, 15.5)
                val ox = 12 + 11 * sin(s); val oy = 10.5 - 11 * cos(s); trait(12 + 5 * sin(s), 10.5 - 5 * cos(s), ox, oy); pointe(ox, oy, d.coerceIn(-145.0, 145.0)) }
            "straight" -> fleche(0.0)
            else -> fleche((if (d != 0.0) d else (if ("right" in x.genre) 1 else -1) * (if (x.genre.startsWith("slight")) 30.0 else if (x.genre.startsWith("sharp")) 135.0 else 90.0)).coerceIn(-150.0, 150.0))
        }
        return b
    }
}
