package io.github.corilo.inkpagespen

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

// Status screen: is the helper on, is InkPages talking to it, is it drawing.
// Plain black-on-white views, large text: made for e-ink.
class MainActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    private lateinit var status: TextView
    private lateinit var toggle: Button
    private lateinit var grant: Button

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = (20 * resources.displayMetrics.density).toInt()
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad, pad, pad)
            setBackgroundColor(Color.WHITE)
        }
        fun text(s: String, size: Float, bold: Boolean = false) = TextView(this).apply {
            text = s
            textSize = size
            setTextColor(Color.BLACK)
            if (bold) setTypeface(typeface, Typeface.BOLD)
            setPadding(0, pad / 3, 0, pad / 3)
        }
        fun button(label: String, onClick: () -> Unit) = Button(this).apply {
            text = label
            textSize = 18f
            isAllCaps = false
            setOnClickListener { onClick() }
        }
        col.addView(text("InkPages Pen", 28f, true))
        col.addView(text("Instant pen ink for InkPages notebooks in Obsidian, drawn with BOOX's own pen engine — only on the page, never on menus or other apps.", 17f))
        status = text("", 18f)
        col.addView(status)
        grant = button("1. Allow “Display over other apps”") {
            startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
        }
        col.addView(grant)
        toggle = button("") {
            if (PenService.running) PenService.stop(this) else PenService.start(this)
            main.postDelayed({ refresh() }, 400)
        }
        col.addView(toggle)
        col.addView(button("Re-learn screen position and scale") {
            Prefs(this).clearOffsets()
            if (PenService.running) {
                PenService.stop(this)
                main.postDelayed({ PenService.start(this); refresh() }, 600)
            }
        })
        col.addView(text("How to use", 20f, true))
        col.addView(
            text(
                "• Keep this app running (it starts by itself after a restart).\n" +
                    "• In Obsidian → Settings → InkPages, “Instant ink with the InkPages Pen app” is On by default.\n" +
                    "• Open a notebook and write: the stroke appears instantly; InkPages' finished stroke replaces it when you lift the pen.\n" +
                    "• Menus, toolbars, dialogs, other tools (eraser, lasso, text) and other apps are never drawn on.\n" +
                    "• The first few strokes teach it exactly where Obsidian sits on the screen.\n\n" +
                    "If the button above doesn't let you allow “Display over other apps”: do it in the BOOX's own Settings. Find InkPages Pen among the apps there and turn on displaying over other apps.\n\n" +
                    "If the permission switch is greyed out (“restricted setting”): open this app's App info, tap ⋮ (top right) → “Allow restricted settings”, then try again.\n\n" +
                    "Based on Boox Rapid Draw by Sergey Lappo (MIT licence).",
                16f
            )
        )
        setContentView(ScrollView(this).apply {
            addView(col, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            setBackgroundColor(Color.WHITE)
        })
    }

    override fun onResume() {
        super.onResume()
        // first open with the permission granted: start right away
        if (Settings.canDrawOverlays(this) && !PenService.running && Prefs(this).enabled) PenService.start(this)
        tick.run()
    }

    override fun onPause() {
        super.onPause()
        main.removeCallbacks(tick)
    }

    private val tick = object : Runnable {
        override fun run() {
            refresh()
            main.postDelayed(this, 1000)
        }
    }

    private fun refresh() {
        val allowed = Settings.canDrawOverlays(this)
        grant.visibility = if (allowed) android.view.View.GONE else android.view.View.VISIBLE
        toggle.isEnabled = allowed
        toggle.text = if (PenService.running) "Stop InkPages Pen" else "Start InkPages Pen"
        val ago = if (PenService.lastContactWall == 0L) "never"
        else "${(System.currentTimeMillis() - PenService.lastContactWall) / 1000} s ago"
        status.text = buildString {
            append("Permission: ").append(if (allowed) "granted ✓" else "needed (button below)").append('\n')
            append("Running: ").append(if (PenService.running) "yes ✓" else "no").append('\n')
            append("Last message from InkPages: ").append(ago).append('\n')
            append("Drawing now: ").append(if (PenService.drawingNow) "yes" else "no").append(" — ").append(PenService.why).append('\n')
            append("Screen position: ").append(PenService.offsetText).append('\n')
            append("Pen area: ").append(PenService.areaText).append('\n')
            append("Pen: ").append(PenService.penText).append('\n')
            append("Pen button: ").append(PenService.buttonText).append('\n')
            append("Quick line: ").append(PenService.lookText).append(" (change in Obsidian → Settings → InkPages)")
        }
    }
}
