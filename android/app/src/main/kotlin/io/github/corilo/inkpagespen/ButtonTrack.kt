package io.github.corilo.inkpagespen

// The pen's side button as BOOX's pen reader reports it. Two routes are known:
// the erasing callbacks (onBeginRawErasing...), and on some firmware a
// *drawing* stroke whose first flag is true. That flag's meaning isn't
// documented, so it only counts as "erasing" once ordinary strokes have shown
// it false (at least 3 times) and it is true on a minority of recent strokes:
// if it is true on every stroke, it means something else and nothing erases.
class ButtonTrack {
    private val hist = ArrayDeque<Boolean>()
    var falseSeen = 0
        private set
    var viaFlag = 0
        private set
    var viaErasing = 0
        private set
    var lastVia = ""
        private set
    var lastAt = 0L
        private set

    // A drawing stroke began with this first flag: is it an erase?
    fun drawingBegins(flag: Boolean, now: Long): Boolean {
        val trues = hist.count { it } + (if (flag) 1 else 0)
        val erase = flag && falseSeen >= 3 && trues * 2 < hist.size + 1
        hist.addLast(flag)
        if (hist.size > 20) hist.removeFirst()
        if (!flag) falseSeen++
        if (erase) note("drawing flag", now)
        return erase
    }

    fun erasingBegins(now: Long) = note("erasing callbacks", now)

    private fun note(via: String, now: Long) {
        if (via == "drawing flag") viaFlag++ else viaErasing++
        lastVia = via
        lastAt = now
    }

    fun summary(now: Long): String {
        val last = if (lastAt == 0L) "not seen yet" else "${(now - lastAt) / 1000} s ago, via $lastVia"
        return "button strokes: $last (erasing callbacks $viaErasing, drawing flag $viaFlag); " +
            "drawing flag true on ${hist.count { it }} of the last ${hist.size} strokes"
    }
}
