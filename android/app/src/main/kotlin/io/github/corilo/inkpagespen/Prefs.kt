package io.github.corilo.inkpagespen

import android.content.Context

class Prefs(context: Context) {
    private val p = context.getSharedPreferences("inkpages_pen", Context.MODE_PRIVATE)

    // the user switched the helper on (survives reboots)
    var enabled: Boolean
        get() = p.getBoolean("enabled", true)
        set(v) = p.edit().putBoolean("enabled", v).apply()

    // Where Obsidian's page sits on the screen and how big a CSS pixel is in
    // screen pixels, learned from pen touches, per orientation ("p" / "l").
    // (0.2.0 saved only the offset, learned with a possibly wrong scale: those
    // are ignored.)
    class Cal(val x: Int, val y: Int, val k: Double)

    fun calibration(orient: String): Cal? {
        if (!p.contains("k_$orient")) return null
        return Cal(p.getInt("ox_$orient", 0), p.getInt("oy_$orient", 0), p.getFloat("k_$orient", 1f).toDouble())
    }

    fun setCalibration(orient: String, x: Int, y: Int, k: Double) =
        p.edit().putInt("ox_$orient", x).putInt("oy_$orient", y).putFloat("k_$orient", k.toFloat()).apply()

    fun clearCalibration(orient: String) = p.edit()
        .remove("ox_$orient").remove("oy_$orient").remove("k_$orient").apply()

    fun clearOffsets() = p.edit()
        .remove("ox_p").remove("oy_p").remove("k_p")
        .remove("ox_l").remove("oy_l").remove("k_l").apply()
}
