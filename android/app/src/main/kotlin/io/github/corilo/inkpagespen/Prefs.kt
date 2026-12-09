package io.github.corilo.inkpagespen

import android.content.Context

class Prefs(context: Context) {
    private val p = context.getSharedPreferences("inkpages_pen", Context.MODE_PRIVATE)

    // the user switched the helper on (survives reboots)
    var enabled: Boolean
        get() = p.getBoolean("enabled", true)
        set(v) = p.edit().putBoolean("enabled", v).apply()

    // where Obsidian's page sits on the screen, learned from pen touches,
    // per orientation ("p" / "l")
    fun offset(orient: String): IntArray? {
        if (!p.contains("ox_$orient")) return null
        return intArrayOf(p.getInt("ox_$orient", 0), p.getInt("oy_$orient", 0))
    }

    fun setOffset(orient: String, x: Int, y: Int) =
        p.edit().putInt("ox_$orient", x).putInt("oy_$orient", y).apply()

    fun clearOffsets() = p.edit().remove("ox_p").remove("oy_p").remove("ox_l").remove("oy_l").apply()
}
