package io.github.corilo.inkpagespen

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Settings

// Start again after a reboot or an app update, if it was running before.
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (!Settings.canDrawOverlays(context)) return
        if (!Prefs(context).enabled) return
        PenService.start(context)
    }
}
