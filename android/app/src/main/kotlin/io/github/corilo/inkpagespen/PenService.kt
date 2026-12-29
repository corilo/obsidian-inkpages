package io.github.corilo.inkpagespen

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.RectF
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.Gravity
import android.view.SurfaceView
import android.view.WindowManager
import com.onyx.android.sdk.data.note.TouchPoint
import com.onyx.android.sdk.pen.RawInputCallback
import com.onyx.android.sdk.pen.TouchHelper
import com.onyx.android.sdk.pen.data.TouchPointList
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

// Draws the pen stroke straight onto the e-ink screen with BOOX's raw
// drawing API — but only inside the rectangles InkPages sends (the visible
// pages), only with the pen InkPages has selected, and only while InkPages
// keeps saying so (it repeats its state every second; if it goes quiet —
// Obsidian closed, another app in front — drawing stops within 2.5 s).
// Everywhere else the pen works normally: menus, toolbars, other apps.
class PenService : Service() {
    companion object {
        const val PORT = 47291
        const val VERSION = "0.6.8"
        private const val CHANNEL = "inkpages_pen"
        private const val TAG = "InkPagesPen"

        // shown by MainActivity
        @Volatile var running = false
        @Volatile var drawingNow = false
        @Volatile var why = "waiting for InkPages"
        @Volatile var lastContactWall = 0L
        @Volatile var offsetText = "not learned yet"
        @Volatile var lookText = "—"
        @Volatile var areaText = "—"
        @Volatile var buttonText = "not pressed yet"
        @Volatile var penText = "—"

        fun start(ctx: Context) {
            ctx.startForegroundService(Intent(ctx, PenService::class.java))
        }

        fun stop(ctx: Context) {
            ctx.startService(Intent(ctx, PenService::class.java).setAction("STOP"))
        }
    }

    private val main = Handler(Looper.getMainLooper())
    private lateinit var prefs: Prefs
    private lateinit var wm: WindowManager
    private var view: SurfaceView? = null
    private var th: TouchHelper? = null
    // 0.6.8: BOOX's pen reader can't hear this tablet's pen, so InkPages sends
    // the strokes (null: it can, and th draws them)
    private var fed: FedPen? = null
    private var fedStrokes = 0
    private var fedId = -1L
    private var fedAt = 0L // uptime ms of the last points
    private val fedPts = ArrayList<Float>() // view px
    private var server: HelperServer? = null
    private var opened = false
    private var lastKey = ""
    @Volatile private var lastStateAt = 0L
    // user tweaks sent by InkPages (Settings → InkPages Pen)
    private var quietMs = 2500L
    private var refreshMs = 600
    private val viewLoc = IntArray(2)

    // where Obsidian's WebView starts on the screen (px), and the size of one
    // of its CSS pixels in screen pixels. Obsidian's devicePixelRatio is only
    // the first guess: on some BOOX setups (per-app DPI) it is not the real
    // ratio, which made the quick line work on only part of the page.
    private var offX = 0
    private var offY = 0
    private var k = 1.0
    private var kNote = ""
    private var offOrient = ""
    private var offLearned = false
    // pen-downs seen by both sides: css x, css y, screen x, screen y
    private val pairs = ArrayList<DoubleArray>()
    // a stroke is being drawn right now: don't touch the drawing area
    @Volatile private var penIsDown = false

    // the overlay's size when BOOX's pen drawing was started: BOOX keeps the
    // area it was opened with, so a rotation (or any resize) needs a restart,
    // or the quick line keeps working on only part of the screen
    private var openW = 0
    private var openH = 0
    private var drawingSinceWall = 0L
    // pen strokes InkPages saw on its page that the BOOX reader didn't
    private var misses = 0
    // a pen-down was matched on both sides at least once (so the clocks
    // agree and a mismatch really is a missed stroke)
    private var everMatched = false
    private var firstMissAt = 0L
    private var restarts = 0
    private var restartedAt = 0L
    private var lastRects: List<Rect> = emptyList()
    // the keep-out areas that go with lastRects, and the current pen style:
    // cached so they can be pushed to BOOX again after every time raw drawing
    // is re-enabled (which resets the firmware pen to the global/system one)
    private var lastEx: List<Rect> = emptyList()
    private var inkStyle = TouchHelper.STROKE_STYLE_PENCIL
    // where BOOX's quick line really works, in Obsidian's CSS px (sent back
    // to InkPages, which draws its own live line outside it)
    @Volatile private var areaCss: JSONArray? = null
    // Obsidian's viewport (CSS px), for checking what was learned
    private var lastVw = 0.0
    private var lastVh = 0.0

    // when BOOX's reader last saw the pen go down to write / to erase (side
    // button held, or the eraser end): InkPages asks, so that the side button
    // erases even though Obsidian's WebView isn't told about the button
    @Volatile private var lastWriteAt = 0L
    @Volatile private var lastEraseAt = 0L
    @Volatile private var erasingNow = false
    // 0.6.6: the button's erase strokes, sent to InkPages as paths (Obsidian's
    // CSS px) so it can erase along them even if its WebView never saw the
    // pen (BOOX may keep a button stroke to itself)
    private val button = ButtonTrack()
    @Volatile private var strokeErases = false
    private val erasePts = ArrayList<Float>() // view px, guarded by itself
    private var eraseT0 = 0L
    private var eraseSeq = 0L
    private val eraseRecs = ArrayList<JSONObject>() // guarded by itself

    // ---- keeping the quick line on screen (0.6.0) ----------------------------
    // After each stroke BOOX hands the screen back to Obsidian (pen-up
    // refresh), but Obsidian's WebView takes a second or two to show its own
    // ink on e-ink: the stroke vanished meanwhile. So every finished stroke is
    // also painted on this app's (transparent) overlay, which stays on screen
    // until the pen has rested and InkPages says its ink is drawn.
    private var inkBmp: Bitmap? = null
    private var inkShown = false
    private var inkWidth = 3f
    private var inkColor = Color.BLACK
    @Volatile private var lastPenUpAt = 0L // uptime ms
    private var lastPenUpWall = 0L
    private var pluginInkAt = 0L // wall ms: InkPages drew its last finished stroke
    // InkPages 0.35.5+: goes up when its ink changes other than by a new
    // stroke (undo, erase…); -1 for an older InkPages
    @Volatile private var pluginRev = -1L
    // the strokes in inkBmp, with when they ended (wall ms)
    private val keptStrokes = ArrayList<Pair<FloatArray, Long>>()
    private val inkPaint = Paint().apply {
        isAntiAlias = true
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }

    // last pen-down seen by the raw reader (screen px, wall-clock ms)
    private var rawDownX = 0f
    private var rawDownY = 0f
    private var rawDownAt = 0L

    override fun onBind(intent: Intent?) = null

    override fun onCreate() {
        super.onCreate()
        prefs = Prefs(this)
        wm = getSystemService(WINDOW_SERVICE) as WindowManager
        startInForeground()
        createOverlay()
        server = HelperServer(PORT, ::handle).also { it.start() }
        main.postDelayed(watchdog, 500)
        running = true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "STOP") {
            prefs.enabled = false
            stopSelf()
            return START_NOT_STICKY
        }
        prefs.enabled = true
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        drawingNow = false
        why = "stopped"
        main.removeCallbacksAndMessages(null)
        server?.stop()
        try { th?.closeRawDrawing() } catch (_: Exception) {}
        fed?.close()
        try { view?.let { wm.removeViewImmediate(it) } } catch (_: Exception) {}
        super.onDestroy()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // rotation: positions change; InkPages sends new ones within 1/4 s
        main.post {
            view?.getLocationOnScreen(viewLoc)
            lastKey = ""
            setDrawing(false)
            clearKept()
            why = "screen rotated"
        }
        // the overlay is re-laid out by then; restart BOOX's pen there too in
        // case the layout listener doesn't see a size change
        main.postDelayed({ restartRaw("screen rotated") }, 400)
    }

    // ---- notification -------------------------------------------------------
    private fun startInForeground() {
        val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, "InkPages Pen", NotificationManager.IMPORTANCE_MIN).apply {
                setShowBadge(false)
            }
        )
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE
        )
        val stop = PendingIntent.getService(
            this, 1, Intent(this, PenService::class.java).setAction("STOP"),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val n = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_pen)
            .setContentTitle("InkPages Pen is ready")
            .setContentText("Instant ink on InkPages pages only")
            .setContentIntent(open)
            .addAction(Notification.Action.Builder(null, "Stop", stop).build())
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(1, n)
        }
    }

    // ---- overlay + BOOX raw drawing ------------------------------------------
    private fun createOverlay() {
        val v = SurfaceView(this)
        v.setZOrderOnTop(true)
        v.holder.setFormat(PixelFormat.TRANSPARENT)
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSPARENT
        )
        // Android 12+ only lets touches through an overlay of another app if
        // it is mostly transparent (opacity <= 0.8)
        // (0.6.0: 0.78, the most that still passes touches through, so the
        // strokes kept on the overlay are dark enough to read)
        lp.alpha = 0.78f
        lp.gravity = Gravity.START or Gravity.TOP
        wm.addView(v, lp)
        view = v
        val names = PenHardware.names()
        if (!PenHardware.readerHears(names)) {
            val f = FedPen(v)
            fed = f
            describePen(names)
            v.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
                v.getLocationOnScreen(viewLoc)
                openW = v.width
                openH = v.height
                opened = true
            }
            return
        }
        describePen(names)
        val helper = TouchHelper.create(v, 2, callback)
        th = helper
        v.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
            v.getLocationOnScreen(viewLoc)
            if (!opened) {
                opened = true
                openRaw(helper)
            } else if (v.width != openW || v.height != openH) {
                main.postDelayed({ restartRaw("screen size changed") }, 150)
            }
        }
    }

    private fun describePen(names: List<String> = PenHardware.names()) {
        val f = fed
        penText = (if (f == null) "BOOX's pen reader hears it" else
            "writes through the touch screen: InkPages 0.55.1+ sends the strokes; $fedStrokes so far") +
            "; chip ${f?.chip ?: "known"} (${Build.HARDWARE}, ${Build.MODEL}); inputs: " +
            names.distinct().joinToString(", ")
    }

    // ---- strokes sent by InkPages (0.6.8) -------------------------------------
    // {id, begin, end, cancel, sx, sy, pts: [x, y, x, y…]} in Obsidian's CSS px
    private fun feed(m: JSONObject) {
        val f = fed ?: return
        lastStateAt = SystemClock.uptimeMillis()
        val id = m.optLong("id", 0L)
        if (m.optBoolean("begin", false)) {
            if (penIsDown) feedEnd(false)
            if (!drawingOn) return
            m.optJSONArray("pts")?.let { placeFrom(m, it) }
            fedId = id
            fedPts.clear()
            penIsDown = true
            main.removeCallbacks(fedRest)
            f.begin(inkWidth, inkColor, inkStyle)
        }
        if (!penIsDown || id != fedId) return
        fedAt = SystemClock.uptimeMillis()
        val a = m.optJSONArray("pts")
        if (a != null) {
            var i = 0
            while (i + 1 < a.length()) {
                val x = (a.optDouble(i) * k + offX - viewLoc[0]).toFloat()
                val y = (a.optDouble(i + 1) * k + offY - viewLoc[1]).toFloat()
                fedPts.add(x)
                fedPts.add(y)
                f.add(x, y, inkWidth, lastRects, lastEx)
                i += 2
            }
        }
        if (m.optBoolean("end", false)) feedEnd(m.optBoolean("cancel", false))
    }
    private fun feedEnd(cancel: Boolean) {
        val f = fed ?: return
        if (!penIsDown) return
        f.end()
        penIsDown = false
        lastPenUpAt = SystemClock.uptimeMillis()
        lastPenUpWall = System.currentTimeMillis()
        fedStrokes++
        if (cancel) {
            fedPts.clear()
            clearKept()
            f.rest()
        } else {
            if (fedPts.size >= 4) keepStroke(fedPts.toFloatArray())
            main.postDelayed(fedRest, refreshMs.toLong())
        }
        describePen()
    }
    private val fedRest = Runnable {
        if (penIsDown) return@Runnable
        dropDrawn()
        flushKept()
        fed?.rest()
    }
    // No reader, so no touches to learn from: the browser says where on the
    // screen the pen went down, which gives where Obsidian's page starts.
    private fun placeFrom(m: JSONObject, pts: JSONArray) {
        if (!m.has("sx") || pts.length() < 2) return
        val ox = ((m.optDouble("sx") - pts.optDouble(0)) * k)
        val oy = ((m.optDouble("sy") - pts.optDouble(1)) * k)
        if (ox.isNaN() || oy.isNaN() || (abs(ox) < 1 && abs(oy) < 1)) return
        if (!plausible(k, ox, oy)) return
        val nx = ox.roundToInt()
        val ny = oy.roundToInt()
        if (abs(nx - offX) <= 1 && abs(ny - offY) <= 1) return
        // the page areas were worked out with the old position
        lastRects.forEach { it.offset(nx - offX, ny - offY) }
        lastEx.forEach { it.offset(nx - offX, ny - offY) }
        offX = nx
        offY = ny
        kNote = "from the browser"
        lastKey = ""
        describe()
    }

    private fun openRaw(helper: TouchHelper) {
        try {
            openW = view?.width ?: 0
            openH = view?.height ?: 0
            helper.setMultiRegionMode()
            // the pen (and area) BOOX starts with, mirrored into our cache so
            // reassertPenStyle()/reassertArea() push the same values back after
            // a re-enable until InkPages sends the real pen
            inkColor = Color.BLACK
            inkStyle = TouchHelper.STROKE_STYLE_PENCIL
            inkWidth = 3f
            lastRects = emptyList()
            lastEx = emptyList()
            helper.setStrokeColor(Color.BLACK)
            helper.setStrokeStyle(TouchHelper.STROKE_STYLE_PENCIL)
            helper.setStrokeWidth(3f)
            helper.setLimitRect(listOf(Rect(0, 0, 1, 1)), listOf())
            helper.openRawDrawing()
            helper.setPenUpRefreshTimeMs(refreshMs)
            helper.setRawDrawingEnabled(false)
            helper.setRawInputReaderEnable(false)
            armButton(helper)
        } catch (e: Exception) {
            Log.e(TAG, "could not start BOOX raw drawing", e)
            why = "BOOX pen API failed: ${e.message}"
        }
    }

    // Close and reopen BOOX's pen drawing at the overlay's current size; the
    // next message from InkPages (within a second) sets the area again.
    private fun restartRaw(reason: String) {
        val h = th ?: return
        if (!opened) return
        if (penIsDown) {
            main.postDelayed({ restartRaw(reason) }, 300)
            return
        }
        val v = view
        if (reason != "missed strokes" && v != null && v.width == openW && v.height == openH) return
        try { h.closeRawDrawing() } catch (_: Exception) {}
        clearKept()
        drawingOn = false
        drawingNow = false
        drawingSinceWall = 0L
        lastKey = ""
        openRaw(h)
        restarts++
        restartedAt = System.currentTimeMillis()
        why = "pen restarted ($reason)"
        describe()
    }

    // The side button erases only while BOOX is told so, and switching its
    // drawing on or off resets that (found by the Notable app on a Note Air
    // 4C: "Every setRawDrawingEnabled call resets the firmware's eraser
    // channel"). 0.6.5 said it once, at start, then switched drawing on and
    // off all the time: the button did nothing. Say it after every switch.
    private fun armButton(h: TouchHelper? = th) {
        try {
            h?.enableSideBtnErase(true)
        } catch (e: Throwable) {
            Log.w(TAG, "enableSideBtnErase failed", e)
        }
    }

    private var drawingOn = false
    // InkPages' eraser is on and the pen button switches back: BOOX's reader
    // stays on to tell a button press, but draws nothing
    @Volatile private var listening = false
    private fun setListen(on: Boolean) {
        val h = th ?: return
        if (on == listening || !opened) return
        try {
            if (on) {
                if (drawingOn) setDrawing(false)
                h.setRawDrawingRenderEnabled(false)
                h.setRawInputReaderEnable(true)
            } else if (!drawingOn) {
                h.setRawInputReaderEnable(false)
            }
            armButton(h)
            listening = on
        } catch (e: Exception) {
            Log.w(TAG, "listen failed", e)
        }
    }
    // Enabling BOOX's raw drawing resets the firmware's stroke colour/style
    // (and, on some firmware, the draw area) to the device's global pen —
    // whatever another app, e.g. NeoReader with a green marker, last set. We
    // only ever re-sent our pen on a page/pen change, so after such a reset
    // the quick line kept drawing with that system pen until the page changed.
    // Push our cached pen again after every re-enable so it stays InkPages'.
    private fun reassertPenStyle() {
        val h = th ?: return
        if (!opened) return
        try {
            h.setStrokeWidth(inkWidth)
            h.setStrokeColor(inkColor)
            h.setStrokeStyle(inkStyle)
        } catch (e: Exception) {
            Log.w(TAG, "reassert pen failed", e)
        }
    }
    // The draw area too — but only between strokes: setLimitRect restarts
    // BOOX's pen, which would cut a stroke in half if the pen is down.
    private fun reassertArea() {
        val h = th ?: return
        if (!opened || penIsDown || lastRects.isEmpty()) return
        try {
            h.setLimitRect(lastRects, if (lastEx.isEmpty()) listOf(Rect(0, 0, 1, 1)) else lastEx)
        } catch (e: Exception) {
            Log.w(TAG, "reassert area failed", e)
        }
    }
    private fun setDrawing(on: Boolean) {
        fed?.let { f ->
            if (on == drawingOn || !opened) return
            if (on) f.open() else {
                if (penIsDown) feedEnd(false)
                main.removeCallbacks(fedRest)
                f.close()
            }
            drawingOn = on
            drawingNow = on
            return
        }
        val h = th ?: return
        if (on == drawingOn || !opened) return
        try {
            if (on) {
                listening = false
                h.setRawInputReaderEnable(true)
                h.setRawDrawingEnabled(true)
                reassertPenStyle()
                reassertArea()
            } else {
                h.setRawDrawingEnabled(false)
                h.setRawInputReaderEnable(false)
            }
            armButton(h)
            drawingOn = on
            drawingNow = on
            drawingSinceWall = if (on) System.currentTimeMillis() else 0L
        } catch (e: Exception) {
            Log.w(TAG, "toggle failed", e)
        }
    }

    private val callback = object : RawInputCallback() {
        override fun onBeginRawDrawing(b: Boolean, p: TouchPoint?) {
            penIsDown = true
            val now = System.currentTimeMillis()
            if (button.drawingBegins(b, now)) {
                // some firmware: a button stroke comes as drawing, flagged
                beginErase(p, now)
                return
            }
            strokeErases = false
            lastWriteAt = now
            if (p != null) {
                rawDownX = p.x + viewLoc[0]
                rawDownY = p.y + viewLoc[1]
                rawDownAt = System.currentTimeMillis()
            }
            // the pen stayed near the screen after the last stroke, so
            // onPenActive didn't come again: make sure this one is drawn
            val h = th
            if (drawingOn && h != null && !h.isRawDrawingRenderEnabled) h.setRawDrawingRenderEnabled(true)
            // writing without a hover event: onPenActive didn't re-push the
            // pen, so do it here (colour/style only — never the area while the
            // pen is down, that would cut the stroke)
            if (drawingOn) reassertPenStyle()
        }
        override fun onEndRawDrawing(b: Boolean, p: TouchPoint?) {
            if (strokeErases) endErase(p)
            penIsDown = false
            lastPenUpAt = SystemClock.uptimeMillis()
            lastPenUpWall = System.currentTimeMillis()
        }
        override fun onRawDrawingTouchPointMoveReceived(p: TouchPoint?) {
            if (strokeErases) addErasePoint(p)
        }
        override fun onRawDrawingTouchPointListReceived(l: TouchPointList?) {
            val pts = l?.points ?: return
            if (pts.isEmpty()) return
            if (strokeErases) {
                fillErase(pts)
                return // an erase: not ink to keep on screen
            }
            val xy = FloatArray(pts.size * 2)
            pts.forEachIndexed { i, t ->
                xy[2 * i] = t.x
                xy[2 * i + 1] = t.y
            }
            main.post { keepStroke(xy) }
        }
        override fun onBeginRawErasing(b: Boolean, p: TouchPoint?) {
            val now = System.currentTimeMillis()
            button.erasingBegins(now)
            beginErase(p, now)
        }
        override fun onEndRawErasing(b: Boolean, p: TouchPoint?) {
            endErase(p)
        }
        override fun onRawErasingTouchPointMoveReceived(p: TouchPoint?) {
            addErasePoint(p)
        }
        override fun onRawErasingTouchPointListReceived(l: TouchPointList?) {
            fillErase(l?.points ?: return)
        }
        override fun onPenActive(p: TouchPoint?) {
            if (drawingOn) {
                th?.setRawDrawingEnabled(true)
                // the pen hovers here just before a stroke: re-push our pen
                // (and area, pen still up) so the reset above can't leave the
                // quick line on BOOX's global/system pen
                reassertPenStyle()
                if (!penIsDown) reassertArea()
                armButton()
            }
        }
        override fun onPenUpRefresh(r: RectF?) {
            // the timer of the previous stroke: if the next one has already
            // started, switching the quick line off now would cut it short
            if (penIsDown) return
            // our copy of the finished strokes goes up as BOOX's own goes
            // (without the ones InkPages has drawn meanwhile)
            main.post {
                dropDrawn()
                flushKept()
            }
            // let the app's own (finished) stroke show through again
            th?.setRawDrawingRenderEnabled(false)
            super.onPenUpRefresh(r)
        }
    }

    // ---- the button's erase strokes ------------------------------------------
    private fun beginErase(p: TouchPoint?, now: Long) {
        erasingNow = true
        strokeErases = true
        main.post { clearKept() } // what's kept may be erased now
        lastEraseAt = now
        eraseT0 = now
        synchronized(erasePts) { erasePts.clear() }
        addErasePoint(p)
        // a pen-down all the same (for learning the screen position)
        if (p != null) {
            rawDownX = p.x + viewLoc[0]
            rawDownY = p.y + viewLoc[1]
            rawDownAt = now
        }
        buttonText = button.summary(now)
    }
    private fun addErasePoint(p: TouchPoint?) {
        if (p == null) return
        synchronized(erasePts) {
            if (erasePts.size < 4000) {
                erasePts.add(p.x)
                erasePts.add(p.y)
            }
        }
    }
    // the whole path, when the firmware sent few or no move events
    private fun fillErase(pts: List<TouchPoint>) {
        synchronized(erasePts) {
            if (erasePts.size / 2 >= pts.size) return
            erasePts.clear()
            for (t in pts.take(2000)) {
                erasePts.add(t.x)
                erasePts.add(t.y)
            }
        }
    }
    private fun endErase(p: TouchPoint?) {
        if (!strokeErases) return
        addErasePoint(p)
        strokeErases = false
        erasingNow = false
        val now = System.currentTimeMillis()
        // view px → screen px → Obsidian's CSS px (as InkPages measures them)
        val css = JSONArray()
        synchronized(erasePts) {
            var i = 0
            while (i + 1 < erasePts.size) {
                css.put(Math.round((erasePts[i] + viewLoc[0] - offX) / k * 10) / 10.0)
                css.put(Math.round((erasePts[i + 1] + viewLoc[1] - offY) / k * 10) / 10.0)
                i += 2
            }
            erasePts.clear()
        }
        val rec = JSONObject().put("id", ++eraseSeq).put("t0", eraseT0).put("t1", now).put("pts", css)
        synchronized(eraseRecs) {
            eraseRecs.add(rec)
            while (eraseRecs.size > 20) eraseRecs.removeAt(0)
        }
        buttonText = button.summary(now)
    }
    // the last 20 s of erase strokes, for InkPages (it skips what it has done)
    private fun recentErases(): JSONArray {
        val now = System.currentTimeMillis()
        val a = JSONArray()
        synchronized(eraseRecs) {
            eraseRecs.removeAll { now - it.optLong("t1") > 20000 }
            for (r in eraseRecs) a.put(r)
        }
        return a
    }

    private fun keepStroke(xy: FloatArray) {
        val v = view ?: return
        if (!drawingOn || v.width <= 0 || v.height <= 0) return
        var bmp = inkBmp
        if (bmp == null || bmp.width != v.width || bmp.height != v.height) {
            bmp?.recycle()
            bmp = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888)
            inkBmp = bmp
        }
        keptStrokes.add(Pair(xy, System.currentTimeMillis()))
        drawKept(Canvas(bmp!!), xy)
        inkShown = true
        // shown at the pen-up refresh (repainting this window while BOOX
        // draws the next stroke could wipe that stroke off the screen)
        keptDirty = true
    }

    private fun drawKept(c: Canvas, xy: FloatArray) {
        inkPaint.color = inkColor
        inkPaint.strokeWidth = inkWidth
        if (xy.size == 2) {
            c.drawPoint(xy[0], xy[1], inkPaint)
        } else {
            val path = Path()
            path.moveTo(xy[0], xy[1])
            var i = 2
            while (i < xy.size) {
                path.lineTo(xy[i], xy[i + 1])
                i += 2
            }
            c.drawPath(path, inkPaint)
        }
    }

    // At BOOX's pen-up refresh (the one safe moment to repaint): leave out
    // the strokes InkPages has drawn by now; the newest stays until it has.
    private fun dropDrawn() {
        if (pluginRev < 0 || keptStrokes.isEmpty()) return
        val left = keptStrokes.filter { it.second > pluginInkAt + 100 }
        if (left.size == keptStrokes.size) return
        keptStrokes.clear()
        keptStrokes.addAll(left)
        val bmp = inkBmp ?: return
        bmp.eraseColor(Color.TRANSPARENT)
        val c = Canvas(bmp)
        for (k in keptStrokes) drawKept(c, k.first)
        inkShown = keptStrokes.isNotEmpty()
        keptDirty = true
    }

    private fun postKept() {
        val v = view ?: return
        val c = try { v.holder.lockCanvas() } catch (_: Exception) { null } ?: return
        try {
            c.drawColor(Color.TRANSPARENT, PorterDuff.Mode.CLEAR)
            if (inkShown) inkBmp?.let { c.drawBitmap(it, 0f, 0f, null) }
        } finally {
            try { v.holder.unlockCanvasAndPost(c) } catch (_: Exception) {}
        }
    }

    // InkPages' own ink is there (or the page moved): take ours away.
    private fun clearKept() {
        keptStrokes.clear()
        if (!inkShown) return
        inkShown = false
        inkBmp?.eraseColor(Color.TRANSPARENT)
        if (penIsDown) keptDirty = true else postKept()
    }
    private var keptDirty = false
    private fun flushKept() {
        if (!keptDirty || penIsDown) return
        keptDirty = false
        postKept()
    }

    private val watchdog = object : Runnable {
        override fun run() {
            // (InkPages went away in the middle of a stroke it was sending)
            if (fed != null && penIsDown && SystemClock.uptimeMillis() - fedAt > 3000) feedEnd(false)
            // (in case BOOX's pen-up refresh didn't come)
            if (keptDirty && !penIsDown && SystemClock.uptimeMillis() - lastPenUpAt > 1500) flushKept()
            if (inkShown && !penIsDown) {
                val idle = SystemClock.uptimeMillis() - lastPenUpAt
                val drawn = pluginInkAt >= lastPenUpWall - 100
                // Taking the copy away repaints this window, and if the next
                // stroke starts just then BOOX wipes it (and the page flashes):
                // with 2 s that happened to whoever writes with short pauses.
                // A newer InkPages says when its ink changes, and strokes it has
                // drawn go at the next pen-up refresh, so only a long rest here.
                val soon = if (pluginRev >= 0) 15000L else 2000L
                if ((idle > soon && drawn) || idle > soon + 2000) clearKept()
            }
            // (never in the middle of a stroke: InkPages holds its messages
            // while the pen is down, so a long stretch of writing looked
            // like Obsidian had gone, and the quick line went off mid-stroke)
            if (drawingOn && !penIsDown && SystemClock.uptimeMillis() - lastStateAt > quietMs) {
                setDrawing(false)
                clearKept()
                why = "InkPages went quiet (Obsidian closed or in the background)"
            }
            main.postDelayed(this, 500)
        }
    }

    // ---- messages from InkPages ----------------------------------------------
    private fun handle(method: String, path: String, body: String): String {
        if (path.startsWith("/pen") && method == "POST") return penAnswer(body)
        if (path.startsWith("/stroke") && method == "POST") {
            val m = try { JSONObject(body) } catch (e: Exception) { return err("bad JSON") }
            main.post { try { feed(m) } catch (e: Exception) { Log.w(TAG, "stroke failed", e) } }
            return JSONObject().put("ok", true).put("feed", fed != null && drawingOn).toString()
        }
        if (path.startsWith("/state") && method == "POST") {
            val st = try { JSONObject(body) } catch (e: Exception) { return err("bad JSON") }
            val done = CountDownLatch(1)
            main.post {
                try { apply(st) } catch (e: Exception) { Log.w(TAG, "apply failed", e) } finally { done.countDown() }
            }
            done.await(400, TimeUnit.MILLISECONDS)
        }
        return JSONObject()
            .put("ok", true)
            .put("app", "InkPages Pen")
            .put("version", VERSION)
            // an older InkPages leaves the live line to the app when it is
            // "drawing", but doesn't send strokes: it must keep its own line
            .put("drawing", drawingOn && fed == null)
            .put("feed", drawingOn && fed != null)
            .put("pen", penText)
            .put("listening", listening)
            .put("erasingNow", erasingNow)
            .put("erases", recentErases())
            .put("button", buttonText)
            .put("why", why)
            .put("cal", JSONArray().put(offX).put(offY).put(k))
            .put("area", if (drawingOn) areaCss ?: JSONArray() else JSONArray())
            .toString()
    }

    // InkPages: "the pen went down at t (wall-clock ms): writing or erasing?"
    // BOOX's reader is usually first; give it a moment if it isn't.
    private fun penAnswer(body: String): String {
        // InkPages asks about every stroke: it is there and writing
        lastStateAt = SystemClock.uptimeMillis()
        val t = try { JSONObject(body).optLong("t", 0) } catch (_: Exception) { 0L }
        val near = { at: Long -> at != 0L && abs(at - t) <= 400 }
        val until = SystemClock.uptimeMillis() + 150
        while ((drawingOn || listening) && !near(lastWriteAt) && !near(lastEraseAt) && SystemClock.uptimeMillis() < until) {
            try { Thread.sleep(10) } catch (_: InterruptedException) { break }
        }
        val known = near(lastWriteAt) || near(lastEraseAt)
        val erasing = near(lastEraseAt) && (!near(lastWriteAt) || abs(lastEraseAt - t) <= abs(lastWriteAt - t))
        return JSONObject().put("ok", true).put("known", known).put("erasing", erasing).put("erasingNow", erasingNow).toString()
    }

    private fun err(msg: String) = JSONObject().put("ok", false).put("error", msg).toString()

    private fun apply(st: JSONObject) {
        lastStateAt = SystemClock.uptimeMillis()
        lastContactWall = System.currentTimeMillis()
        val dpr = st.optDouble("dpr", 1.0).coerceIn(0.5, 8.0)
        quietMs = st.optLong("quiet", 2500L).coerceIn(1500L, 10000L)
        val refresh = st.optInt("refresh", 600).coerceIn(150, 3000)
        if (refresh != refreshMs && opened) {
            try { th?.setPenUpRefreshTimeMs(refresh) } catch (_: Exception) {}
            refreshMs = refresh
        }
        ensureOffset(st, dpr)
        st.optJSONObject("down")?.let {
            checkMissed(it)
            learnOffset(it, dpr)
        }
        pluginInkAt = st.optLong("inkAt", pluginInkAt)
        val rev = st.optLong("inkRev", -1L)
        if (rev < 0) {
            pluginRev = -1L
        } else if (rev != pluginRev && !penIsDown) {
            // undo, erase, a moved selection…: our copy may show ink that's gone
            if (pluginRev >= 0) clearKept()
            pluginRev = rev
        }
        if (!st.optBoolean("active", false) && st.optBoolean("listen", false)) {
            // eraser on: hear the pen button on the pages, draw nothing
            val lr = boxes(st.optJSONArray("rects"))
            val le = boxes(st.optJSONArray("ex"))
            val h = th
            if (lr.isNotEmpty() && h != null && opened) {
                areaCss = null
                clearKept()
                val key = "listen|$lr|$le"
                if (key != lastKey && !penIsDown) {
                    h.setLimitRect(lr, if (le.isEmpty()) listOf(Rect(0, 0, 1, 1)) else le)
                    lastKey = key
                    lastRects = lr
                    lastEx = le
                }
                setListen(true)
                why = "eraser: listening for the pen button"
                return
            }
        }
        setListen(false)
        if (!st.optBoolean("active", false)) {
            areaCss = null
            why = st.optString("why", "not writing")
            setDrawing(false)
            clearKept()
            return
        }
        val rects = boxes(st.optJSONArray("rects"))
        val ex = boxes(st.optJSONArray("ex"))
        if (rects.isEmpty()) {
            why = "no page on screen"
            setDrawing(false)
            return
        }
        val width = max(1f, (st.optDouble("w", 2.0) * k).toFloat())
        val color = try { Color.parseColor(st.optString("color", "#000000")) } catch (_: Exception) { Color.BLACK }
        val style = when (st.optString("style")) {
            "fountain" -> TouchHelper.STROKE_STYLE_FOUNTAIN
            "marker" -> TouchHelper.STROKE_STYLE_MARKER
            "brush" -> TouchHelper.STROKE_STYLE_NEO_BRUSH
            "charcoal" -> TouchHelper.STROKE_STYLE_CHARCOAL
            else -> TouchHelper.STROKE_STYLE_PENCIL
        }
        val key = "$rects|$ex|$width|$color|$style"
        if (fed != null) {
            if (key != lastKey && !penIsDown) {
                if (rects != lastRects) clearKept()
                inkWidth = width
                inkColor = color
                inkStyle = style
                lastKey = key
                lastRects = rects
                lastEx = ex
                describe()
            }
            areaCss = cssArea()
            setDrawing(true)
            why = "drawing the strokes InkPages sends"
            lookText = "${st.optString("style")}, ${"%.1f".format(width)} px, ${st.optString("color")}; stays ${refreshMs} ms"
            return
        }
        val h = th ?: return
        // never change the area mid-stroke (it restarts BOOX's pen and the
        // rest of the stroke would not show); InkPages repeats it in 1 s
        if (key != lastKey && !(penIsDown && drawingOn)) {
            // the page moved / the pen changed: what's kept would be misplaced
            if (rects != lastRects) clearKept()
            inkWidth = width
            inkColor = color
            inkStyle = style
            h.setStrokeWidth(width)
            h.setStrokeColor(color)
            h.setStrokeStyle(style)
            // never an empty list: BOOX's library ignores it and keeps the
            // previous keep-out areas, so the quick line stayed off where a
            // ruler, panel or notice had been
            h.setLimitRect(rects, if (ex.isEmpty()) listOf(Rect(0, 0, 1, 1)) else ex)
            lastKey = key
            lastRects = rects
            lastEx = ex
            if (drawingOn) h.setRawDrawingEnabled(true)
            armButton(h)
            describe()
        }
        areaCss = cssArea()
        setDrawing(true)
        why = "drawing on the InkPages page"
        lookText = "${st.optString("style")}, ${"%.1f".format(width)} px, ${st.optString("color")}; " +
            "stays ${refreshMs} ms; off after ${quietMs} ms"
    }

    // InkPages saw a pen-down on its page. If BOOX's reader was on for a
    // while and didn't see it, the quick line isn't working there: restart
    // BOOX's pen; if strokes are still missed after that, what was learned
    // about the screen is wrong, so start again from the guess.
    private fun checkMissed(d: JSONObject) {
        val t = d.optLong("t", 0)
        if (t == 0L || !drawingOn || drawingSinceWall == 0L || t - drawingSinceWall < 1500) return
        val seen = rawDownAt != 0L && abs(t - rawDownAt) <= 500
        if (seen) {
            misses = 0
            everMatched = true
            return
        }
        if (!everMatched) return
        val now = System.currentTimeMillis()
        if (misses == 0 || now - firstMissAt > 30000) {
            misses = 0
            firstMissAt = now
        }
        misses++
        describe()
        if (misses < 2) return
        misses = 0
        if (now - restartedAt < 60000 && offLearned) {
            // restarting didn't help: forget the learned position and scale
            prefs.clearCalibration(offOrient)
            offOrient = ""
            pairs.clear()
            why = "re-learning the screen position (strokes were missed)"
            restartedAt = 0L
        } else {
            restartRaw("missed strokes")
        }
    }

    // CSS px (Obsidian's viewport) -> this overlay's px
    private fun boxes(a: JSONArray?): List<Rect> {
        val out = ArrayList<Rect>()
        if (a == null) return out
        for (i in 0 until a.length()) {
            val b = a.optJSONArray(i) ?: continue
            if (b.length() < 4) continue
            val l = (b.optDouble(0) * k).roundToInt() + offX - viewLoc[0]
            val t = (b.optDouble(1) * k).roundToInt() + offY - viewLoc[1]
            val r = (b.optDouble(2) * k).roundToInt() + offX - viewLoc[0]
            val bo = (b.optDouble(3) * k).roundToInt() + offY - viewLoc[1]
            if (r - l >= 4 && bo - t >= 4) out.add(Rect(l, t, r, bo))
        }
        return out
    }

    // this overlay's px -> CSS px: the page areas as BOOX really has them,
    // cut to the overlay (and to the size BOOX's pen was opened at)
    private fun cssArea(): JSONArray {
        val out = JSONArray()
        val v = view ?: return out
        var w = v.width
        var hgt = v.height
        if (openW > 0 && openH > 0) { w = min(w, openW); hgt = min(hgt, openH) }
        for (r in lastRects) {
            val l = max(r.left, 0)
            val t = max(r.top, 0)
            val rr = min(r.right, w)
            val b = min(r.bottom, hgt)
            if (rr - l < 4 || b - t < 4) continue
            fun cx(x: Int) = Math.round((x + viewLoc[0] - offX) / k * 10) / 10.0
            fun cy(y: Int) = Math.round((y + viewLoc[1] - offY) / k * 10) / 10.0
            out.put(JSONArray().put(cx(l)).put(cy(t)).put(cx(rr)).put(cy(b)))
        }
        return out
    }

    private fun screenSize(): Pair<Int, Int> {
        if (Build.VERSION.SDK_INT >= 30) {
            val b = wm.currentWindowMetrics.bounds
            return Pair(b.width(), b.height())
        }
        val dm = android.util.DisplayMetrics()
        @Suppress("DEPRECATION")
        wm.defaultDisplay.getRealMetrics(dm)
        return Pair(dm.widthPixels, dm.heightPixels)
    }

    // Use what was learned for this orientation, else a good guess: the
    // scale from Obsidian's devicePixelRatio, or from the screen width when
    // that clearly doesn't fit (Obsidian fills the screen but dpr says
    // otherwise), and the status bar height on top.
    private fun ensureOffset(st: JSONObject, dpr: Double) {
        val (sw, sh) = screenSize()
        val orient = if (sw > sh) "l" else "p"
        lastVw = st.optDouble("vw", lastVw)
        lastVh = st.optDouble("vh", lastVh)
        lastDpr = dpr
        if (orient == offOrient) return
        offOrient = orient
        lastKey = ""
        pairs.clear()
        var saved = prefs.calibration(orient)
        if (saved != null && !plausible(saved.k, saved.x.toDouble(), saved.y.toDouble())) {
            // learned from touches paired wrongly (the quick line then works
            // on only part of the page): start again from the guess
            prefs.clearCalibration(orient)
            saved = null
        }
        if (saved != null) {
            offX = saved.x
            offY = saved.y
            k = saved.k
            offLearned = true
            kNote = "learned"
            describe()
            return
        }
        val vw = st.optDouble("vw", 0.0)
        val vh = st.optDouble("vh", 0.0)
        k = guessK(dpr)
        kNote = if (k == dpr) "Obsidian's devicePixelRatio" else "screen width (Obsidian said ${"%.2f".format(dpr)})"
        val sbId = resources.getIdentifier("status_bar_height", "dimen", "android")
        val sb = if (sbId > 0) resources.getDimensionPixelSize(sbId) else 0
        offY = if (vh > 0 && sh - vh * k >= sb - 2) sb else 0
        offX = if (vw > 0 && sw - vw * k > 2) ((sw - vw * k) / 2).roundToInt().coerceAtLeast(0) else 0
        offLearned = false
        describe()
    }

    private var lastDpr = 1.0

    // the scale from Obsidian's devicePixelRatio, or from the screen width
    // when that clearly doesn't fit (Obsidian fills the screen but dpr says
    // otherwise)
    private fun guessK(dpr: Double): Double {
        val (sw, sh) = screenSize()
        val vw = lastVw
        val vh = lastVh
        if (vw > 0 && vh > 0) {
            val kw = sw / vw
            val fullHeight = vh * kw <= sh + 2 && sh - vh * kw <= sh * 0.15
            if (abs(kw - dpr) / dpr > 0.08 && fullHeight) return kw
        }
        return dpr
    }

    // Can Obsidian really be there? Its scale is close to what the screen
    // says, and its whole window lies on the screen.
    private fun plausible(nk: Double, ox: Double, oy: Double): Boolean {
        val (sw, sh) = screenSize()
        val refs = listOf(lastDpr, guessK(lastDpr), if (lastVw > 0) sw / lastVw else lastDpr)
        if (refs.none { abs(nk - it) / it <= 0.12 }) return false
        val sx = sw * 0.05
        val sy = sh * 0.05
        if (ox < -sx || oy < -sy || ox > sw * 0.5 || oy > sh * 0.5) return false
        if (lastVw > 0 && ox + lastVw * nk > sw + sx) return false
        if (lastVh > 0 && oy + lastVh * nk > sh + sy) return false
        return true
    }

    private fun describe() {
        offsetText = "$offX, $offY px, scale ${"%.3f".format(k)} " +
            (if (offLearned) "(learned from ${max(1, pairs.size)} touches)" else "(guessed: $kNote)")
        val (sw, sh) = screenSize()
        val v = view
        areaText = "screen ${sw}×$sh, pen area ${v?.width ?: 0}×${v?.height ?: 0} " +
            "(opened at ${openW}×$openH); page areas: " +
            (if (lastRects.isEmpty()) "none" else lastRects.joinToString(" ") { "[${it.left},${it.top}–${it.right},${it.bottom}]" }) +
            "; Obsidian ${lastVw.roundToInt()}×${lastVh.roundToInt()} at ${"%.2f".format(lastDpr)}" +
            "; missed strokes $misses, restarts $restarts"
    }

    // InkPages tells us where (in its viewport) and when a pen touched down;
    // we saw the same touch on the screen. Two or more touches far enough
    // apart give the scale too (screen = css × scale + offset).
    private fun learnOffset(d: JSONObject, dpr: Double) {
        val t = d.optLong("t", 0)
        if (rawDownAt == 0L || abs(t - rawDownAt) > 500) return
        rawDownAt = 0L
        pairs.add(doubleArrayOf(d.optDouble("x"), d.optDouble("y"), rawDownX.toDouble(), rawDownY.toDouble()))
        if (pairs.size > 12) pairs.removeAt(0)
        var use: List<DoubleArray> = pairs
        var fit = Calib.fit(use, k)
        // drop a touch that doesn't agree with the others (paired wrongly)
        val keep = use.filter { Calib.residual(it, fit) <= 25.0 }
        if (keep.isNotEmpty() && keep.size < use.size) {
            use = keep
            fit = Calib.fit(use, k)
            pairs.retainAll(keep.toSet())
        }
        if (!plausible(fit.first, fit.second, fit.third)) {
            // the scale can't be right (touches too few or paired wrongly):
            // keep the expected scale and learn only the position
            fit = Calib.fitAt(use, guessK(dpr))
            if (!plausible(fit.first, fit.second, fit.third)) {
                pairs.clear()
                return
            }
        }
        val (nk, ox, oy) = fit
        val nx = ox.roundToInt()
        val ny = oy.roundToInt()
        val same = abs(nx - offX) <= 2 && abs(ny - offY) <= 2 && abs(nk - k) / k < 0.01
        offLearned = true
        if (same) { describe(); return }
        offX = nx
        offY = ny
        k = nk
        prefs.setCalibration(offOrient, nx, ny, nk)
        describe()
        lastKey = ""
    }
}

// The maths of learning where Obsidian is on the screen (kept apart so it
// can be tested on a computer).
object Calib {
    // Least squares for screen = css × k + (ox, oy), one k for both axes
    // (square pixels). With touches too close together the scale is kept.
    fun fit(p: List<DoubleArray>, kNow: Double): Triple<Double, Double, Double> {
        val n = p.size.toDouble()
        val mcx = p.sumOf { it[0] } / n
        val mcy = p.sumOf { it[1] } / n
        val mrx = p.sumOf { it[2] } / n
        val mry = p.sumOf { it[3] } / n
        var sxx = 0.0
        var sxy = 0.0
        var spread = 0.0
        for (a in p) {
            val dx = a[0] - mcx
            val dy = a[1] - mcy
            sxx += dx * dx + dy * dy
            sxy += dx * (a[2] - mrx) + dy * (a[3] - mry)
            for (b in p) spread = maxOf(spread, Math.hypot(a[0] - b[0], a[1] - b[1]))
        }
        var k = kNow
        if (p.size >= 2 && spread >= 150 && sxx > 0) {
            val f = sxy / sxx
            if (f in 0.4..8.0) k = f
        }
        return Triple(k, mrx - k * mcx, mry - k * mcy)
    }

    // the position only, for a scale that's known
    fun fitAt(p: List<DoubleArray>, k: Double): Triple<Double, Double, Double> {
        val n = p.size.toDouble()
        val ox = p.sumOf { it[2] - k * it[0] } / n
        val oy = p.sumOf { it[3] - k * it[1] } / n
        return Triple(k, ox, oy)
    }

    fun residual(a: DoubleArray, f: Triple<Double, Double, Double>): Double =
        Math.hypot(a[2] - (a[0] * f.first + f.second), a[3] - (a[1] * f.first + f.third))
}
