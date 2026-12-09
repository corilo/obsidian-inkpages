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
import android.graphics.Color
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
        const val VERSION = "0.2.0"
        private const val CHANNEL = "inkpages_pen"
        private const val TAG = "InkPagesPen"

        // shown by MainActivity
        @Volatile var running = false
        @Volatile var drawingNow = false
        @Volatile var why = "waiting for InkPages"
        @Volatile var lastContactWall = 0L
        @Volatile var offsetText = "not learned yet"
        @Volatile var lookText = "—"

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
    private var server: HelperServer? = null
    private var opened = false
    private var lastKey = ""
    private var lastStateAt = 0L
    // user tweaks sent by InkPages (Settings → InkPages Pen)
    private var quietMs = 2500L
    private var refreshMs = 600
    private val viewLoc = IntArray(2)

    // where Obsidian's WebView starts on the screen (px)
    private var offX = 0
    private var offY = 0
    private var offOrient = ""
    private var offLearned = false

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
            why = "screen rotated"
        }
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
        lp.alpha = 0.2f
        lp.gravity = Gravity.START or Gravity.TOP
        wm.addView(v, lp)
        view = v
        val helper = TouchHelper.create(v, 2, callback)
        th = helper
        v.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
            v.getLocationOnScreen(viewLoc)
            if (!opened) {
                opened = true
                try {
                    helper.setMultiRegionMode()
                    helper.setStrokeColor(Color.BLACK)
                    helper.setStrokeStyle(TouchHelper.STROKE_STYLE_PENCIL)
                    helper.setStrokeWidth(3f)
                    helper.setLimitRect(listOf(Rect(0, 0, 1, 1)), listOf())
                    helper.openRawDrawing()
                    helper.setPenUpRefreshTimeMs(refreshMs)
                    helper.enableSideBtnErase(true)
                    helper.setRawDrawingEnabled(false)
                    helper.setRawInputReaderEnable(false)
                } catch (e: Exception) {
                    Log.e(TAG, "could not start BOOX raw drawing", e)
                    why = "BOOX pen API failed: ${e.message}"
                }
            }
        }
    }

    private var drawingOn = false
    private fun setDrawing(on: Boolean) {
        val h = th ?: return
        if (on == drawingOn || !opened) return
        try {
            if (on) {
                h.setRawInputReaderEnable(true)
                h.setRawDrawingEnabled(true)
            } else {
                h.setRawDrawingEnabled(false)
                h.setRawInputReaderEnable(false)
            }
            drawingOn = on
            drawingNow = on
        } catch (e: Exception) {
            Log.w(TAG, "toggle failed", e)
        }
    }

    private val callback = object : RawInputCallback() {
        override fun onBeginRawDrawing(b: Boolean, p: TouchPoint?) {
            if (p != null) {
                rawDownX = p.x + viewLoc[0]
                rawDownY = p.y + viewLoc[1]
                rawDownAt = System.currentTimeMillis()
            }
        }
        override fun onEndRawDrawing(b: Boolean, p: TouchPoint?) {}
        override fun onRawDrawingTouchPointMoveReceived(p: TouchPoint?) {}
        override fun onRawDrawingTouchPointListReceived(l: TouchPointList?) {}
        override fun onBeginRawErasing(b: Boolean, p: TouchPoint?) {}
        override fun onEndRawErasing(b: Boolean, p: TouchPoint?) {}
        override fun onRawErasingTouchPointMoveReceived(p: TouchPoint?) {}
        override fun onRawErasingTouchPointListReceived(l: TouchPointList?) {}
        override fun onPenActive(p: TouchPoint?) {
            if (drawingOn) th?.setRawDrawingEnabled(true)
        }
        override fun onPenUpRefresh(r: RectF?) {
            // let the app's own (finished) stroke show through again
            th?.setRawDrawingRenderEnabled(false)
            super.onPenUpRefresh(r)
        }
    }

    private val watchdog = object : Runnable {
        override fun run() {
            if (drawingOn && SystemClock.uptimeMillis() - lastStateAt > quietMs) {
                setDrawing(false)
                why = "InkPages went quiet (Obsidian closed or in the background)"
            }
            main.postDelayed(this, 500)
        }
    }

    // ---- messages from InkPages ----------------------------------------------
    private fun handle(method: String, path: String, body: String): String {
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
            .put("drawing", drawingOn)
            .put("why", why)
            .put("cal", JSONArray().put(offX).put(offY))
            .toString()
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
        st.optJSONObject("down")?.let { learnOffset(it, dpr) }
        if (!st.optBoolean("active", false)) {
            why = st.optString("why", "not writing")
            setDrawing(false)
            return
        }
        val rects = boxes(st.optJSONArray("rects"), dpr)
        val ex = boxes(st.optJSONArray("ex"), dpr)
        if (rects.isEmpty()) {
            why = "no page on screen"
            setDrawing(false)
            return
        }
        val width = max(1f, (st.optDouble("w", 2.0) * dpr).toFloat())
        val color = try { Color.parseColor(st.optString("color", "#000000")) } catch (_: Exception) { Color.BLACK }
        val style = when (st.optString("style")) {
            "fountain" -> TouchHelper.STROKE_STYLE_FOUNTAIN
            "marker" -> TouchHelper.STROKE_STYLE_MARKER
            "brush" -> TouchHelper.STROKE_STYLE_NEO_BRUSH
            "charcoal" -> TouchHelper.STROKE_STYLE_CHARCOAL
            else -> TouchHelper.STROKE_STYLE_PENCIL
        }
        val key = "$rects|$ex|$width|$color|$style"
        val h = th ?: return
        if (key != lastKey) {
            h.setStrokeWidth(width)
            h.setStrokeColor(color)
            h.setStrokeStyle(style)
            h.setLimitRect(rects, ex)
            lastKey = key
            if (drawingOn) h.setRawDrawingEnabled(true)
        }
        setDrawing(true)
        why = "drawing on the InkPages page"
        lookText = "${st.optString("style")}, ${"%.1f".format(width)} px, ${st.optString("color")}; " +
            "stays ${refreshMs} ms; off after ${quietMs} ms"
    }

    // CSS px (Obsidian's viewport) -> this overlay's px
    private fun boxes(a: JSONArray?, dpr: Double): List<Rect> {
        val out = ArrayList<Rect>()
        if (a == null) return out
        for (i in 0 until a.length()) {
            val b = a.optJSONArray(i) ?: continue
            if (b.length() < 4) continue
            val l = (b.optDouble(0) * dpr).roundToInt() + offX - viewLoc[0]
            val t = (b.optDouble(1) * dpr).roundToInt() + offY - viewLoc[1]
            val r = (b.optDouble(2) * dpr).roundToInt() + offX - viewLoc[0]
            val bo = (b.optDouble(3) * dpr).roundToInt() + offY - viewLoc[1]
            if (r - l >= 4 && bo - t >= 4) out.add(Rect(l, t, r, bo))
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

    // Use the offset learned for this orientation, else a good guess: the
    // status bar height if Obsidian's view is shorter than the screen by that.
    private fun ensureOffset(st: JSONObject, dpr: Double) {
        val (sw, sh) = screenSize()
        val orient = if (sw > sh) "l" else "p"
        if (orient == offOrient) return
        offOrient = orient
        lastKey = ""
        val saved = prefs.offset(orient)
        if (saved != null) {
            offX = saved[0]
            offY = saved[1]
            offLearned = true
            offsetText = "$offX, $offY px (learned)"
            return
        }
        val vh = st.optDouble("vh", 0.0) * dpr
        val vw = st.optDouble("vw", 0.0) * dpr
        val sbId = resources.getIdentifier("status_bar_height", "dimen", "android")
        val sb = if (sbId > 0) resources.getDimensionPixelSize(sbId) else 0
        offY = if (vh > 0 && sh - vh >= sb - 2) sb else 0
        offX = if (vw > 0 && sw - vw > 2) ((sw - vw) / 2).roundToInt().coerceAtLeast(0) else 0
        offLearned = false
        offsetText = "$offX, $offY px (guessed)"
    }

    // InkPages tells us where (in its viewport) and when a pen touched down;
    // we saw the same touch on the screen: the difference is the offset.
    private fun learnOffset(d: JSONObject, dpr: Double) {
        val t = d.optLong("t", 0)
        if (rawDownAt == 0L || abs(t - rawDownAt) > 500) return
        val ox = (rawDownX - d.optDouble("x") * dpr).roundToInt()
        val oy = (rawDownY - d.optDouble("y") * dpr).roundToInt()
        if (abs(ox) > 600 || abs(oy) > 600) return
        rawDownAt = 0L
        if (abs(ox - offX) <= 2 && abs(oy - offY) <= 2 && offLearned) return
        offX = ox
        offY = oy
        offLearned = true
        prefs.setOffset(offOrient, ox, oy)
        offsetText = "$offX, $offY px (learned)"
        lastKey = ""
    }
}
