// InkPages Pen — instant e-ink pen preview for the InkPages Obsidian plugin.
// Based on Boox Rapid Draw by Sergey Lappo (MIT, see LICENSE-boox-rapid-draw).
package io.github.corilo.inkpagespen

import android.app.Application
import android.os.Build
import com.onyx.android.sdk.rx.RxManager
import org.lsposed.hiddenapibypass.HiddenApiBypass

class PenApp : Application() {
    override fun onCreate() {
        super.onCreate()
        RxManager.Builder.initAppContext(this)
        // the BOOX pen SDK calls hidden Android APIs
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HiddenApiBypass.addHiddenApiExemptions("")
    }
}
