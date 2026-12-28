package io.github.corilo.inkpagespen

import android.graphics.Rect
import android.util.Log
import android.view.InputDevice
import android.view.View
import com.onyx.android.sdk.api.device.epd.UpdateMode
import com.onyx.android.sdk.device.BaseDevice
import com.onyx.android.sdk.device.Device
import com.onyx.android.sdk.device.SDMDevice

// Tablets whose pen writes through the touch screen (an "active" pen, such as
// InkSense Plus on the Palma 3) have no pen layer of their own. BOOX's pen
// reader only opens pen hardware called hanvon, Wacom or onyx_emp, so there it
// hears nothing and draws nothing. For those pens BOOX expects the app that
// gets the touches to hand the points to the screen itself. Obsidian gets
// them, so InkPages sends them here (0.55.1+) and this draws them, with the
// same screen calls BOOX's own library makes.
object PenHardware {
    private val KNOWN = listOf("hanvon", "Wacom", "onyx_emp")

    // is one of these input devices the pen layer BOOX's reader opens?
    fun readerHears(names: List<String>) = names.any { n -> KNOWN.any { n.contains(it) } }

    fun names(): List<String> = try {
        InputDevice.getDeviceIds().toList().mapNotNull { InputDevice.getDevice(it)?.name }
    } catch (_: Exception) {
        emptyList()
    }
}

// Cuts a stroke to the page: where the line goes on, starts again, or stops.
class StrokeCut {
    enum class Step { START, LINE, STOP, SKIP }

    private var on = false
    fun reset() { on = false }

    fun next(x: Int, y: Int, rects: List<IntArray>, ex: List<IntArray>): Step {
        fun within(r: IntArray) = x >= r[0] && y >= r[1] && x < r[2] && y < r[3]
        val ok = rects.any(::within) && ex.none(::within)
        val was = on
        on = ok
        return when {
            ok && !was -> Step.START
            ok -> Step.LINE
            was -> Step.STOP
            else -> Step.SKIP
        }
    }
}

// The screen calls. BOOX's library picks them by the tablet's chip from a
// fixed list; a newer chip (the Palma 3's may be one) gets a stand-in that
// does nothing. Every BOOX since the Qualcomm ones answers to the same calls,
// so those are used for a chip it doesn't know.
class FedPen(private val view: View) {
    private val dev: BaseDevice =
        if (Device.currentDeviceIndex() == Device.DeviceIndex.BaseDevice) SDMDevice.createDevice() else Device.currentDevice()
    private val cut = StrokeCut()
    private var busy = false // the screen is in pen mode

    val chip: String
        get() = "${Device.currentDeviceIndex()}" +
            (if (dev !== Device.currentDevice()) " (not in BOOX's list; using the Qualcomm calls)" else "")

    private inline fun safely(what: String, f: () -> Unit) {
        try { f() } catch (e: Throwable) { Log.w(TAG, "$what failed", e) }
    }

    fun open() = safely("pen start") { dev.setScreenHandWritingPenState(view, STATE_START) }
    fun close() {
        rest()
        safely("pen stop") { dev.setScreenHandWritingPenState(view, STATE_STOP) }
    }

    fun begin(width: Float, color: Int, style: Int) {
        cut.reset()
        busy = true
        safely("pen down") {
            dev.setScreenHandWritingPenState(view, STATE_DRAW)
            dev.setStrokeStyle(style)
            dev.setStrokeWidth(width)
            dev.setStrokeColor(color)
        }
    }

    fun add(x: Float, y: Float, width: Float, rects: List<Rect>, ex: List<Rect>) {
        fun arr(l: List<Rect>) = l.map { intArrayOf(it.left, it.top, it.right, it.bottom) }
        val step = cut.next(x.toInt(), y.toInt(), arr(rects), arr(ex))
        safely("pen move") {
            when (step) {
                StrokeCut.Step.START -> dev.moveTo(view, x, y, width)
                StrokeCut.Step.LINE -> dev.quadTo(view, x, y, UpdateMode.DU)
                StrokeCut.Step.STOP -> dev.penUp()
                StrokeCut.Step.SKIP -> {}
            }
        }
    }

    fun end() = safely("pen up") { dev.penUp() }

    // give the screen back to Obsidian, which shows the finished stroke
    fun rest() {
        if (!busy) return
        busy = false
        safely("pen rest") {
            dev.leaveScribbleMode(view)
            dev.setScreenHandWritingPenState(view, STATE_PAUSE)
        }
    }

    companion object {
        private const val TAG = "InkPagesPen"
        private const val STATE_STOP = 0
        private const val STATE_START = 1
        private const val STATE_DRAW = 2
        private const val STATE_PAUSE = 3
    }
}
