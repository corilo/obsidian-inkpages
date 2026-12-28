# InkPages Pen (BOOX helper app)

Instant pen ink for InkPages notebooks on BOOX e-ink tablets.

**[Download InkPages Pen 0.6.7 (APK, 21 MB)](https://raw.githubusercontent.com/corilo/obsidian-inkpages/main/android/InkPages-Pen-0.6.7.apk)** ·
[how to install](#install)

Obsidian runs inside a WebView, so the pen reaches InkPages 30–70 ms late and
the e-ink screen needs its own refresh on top. BOOX's own apps avoid this by
drawing the stroke directly on the screen with the BOOX pen engine
(`TouchHelper` raw drawing). InkPages Pen does the same **over** Obsidian —
but only where InkPages says it may:

- InkPages sends, 4× a second when something changes and once a second
  otherwise, the screen rectangles of the visible pages, the rectangles of
  anything on top of them (link chips, text/selection bars, notices, side
  panels), the pen's width on screen, colour and type.
- When a pen stroke on the page wouldn't make ink — eraser / lasso / text /
  shape tool, a menu or dialog open, typing, a locked layer, another tab, or
  Obsidian in the background — InkPages sends "inactive" (or stops talking;
  the app switches itself off after 2.5 s of silence).
- Everywhere else the pen works normally: toolbars, menus, other apps.
- The first pen touches teach the app exactly where Obsidian's page sits on
  the screen (status bar, insets), per orientation.

The connection is a tiny HTTP server bound to `127.0.0.1:47291` — reachable
only from apps on the same tablet.

## Install

1. On the tablet, [download the APK](https://raw.githubusercontent.com/corilo/obsidian-inkpages/main/android/InkPages-Pen-0.6.7.apk)
   and tap it. If Android asks, allow installing apps from your browser.
2. Let it show on top of other apps. On a BOOX, do this in the BOOX's own
   Settings: find **InkPages Pen** among the apps there and turn on displaying
   over other apps. The Android screen that the app's button opens may not let
   you switch it on. If Android says *restricted setting*: App info → ⋮ →
   **Allow restricted settings**.
3. Back in the app: it shows *Running: yes*. It restarts by itself after a
   reboot. Stop it from the app or the notification.
4. In Obsidian → Settings → InkPages → **Instant ink with the InkPages Pen
   app** (On by default) → **Test**.

If you used *Boox Rapid Draw*, stop or uninstall it: both would draw.

## Build

```
cd android
echo "sdk.dir=/path/to/android-sdk" > local.properties
./gradlew assembleDebug          # or assembleRelease with INKPAGES_PEN_KEYSTORE etc. set
./gradlew testDebugUnitTest      # HTTP server tests
```

Needs JDK 17+, Android SDK platform 34. The BOOX SDK comes from
`repo.boox.com` (its TLS is old; recent OpenSSL clients may need a lower
security level, Gradle/Java is fine).

## Credits

Based on [Boox Rapid Draw](https://github.com/sergeylappo/boox-rapid-draw) by
Sergey Lappo, MIT licence (`LICENSE-boox-rapid-draw`). Uses the Onyx BOOX SDK.
