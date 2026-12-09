package io.github.corilo.inkpagespen

import org.junit.Assert.assertEquals
import org.junit.Test

class CalibTest {
    private fun touch(cx: Double, cy: Double, k: Double, ox: Double, oy: Double) =
        doubleArrayOf(cx, cy, cx * k + ox, cy * k + oy)

    @Test
    fun learnsTheRealScaleWhenDprIsWrong() {
        // Obsidian says 1.0 but one CSS px is 2.25 screen px
        val p = listOf(touch(120.0, 200.0, 2.25, 0.0, 48.0), touch(600.0, 260.0, 2.25, 0.0, 48.0))
        val (k, ox, oy) = Calib.fit(p, 1.0)
        assertEquals(2.25, k, 1e-6)
        assertEquals(0.0, ox, 1e-6)
        assertEquals(48.0, oy, 1e-6)
    }

    @Test
    fun keepsScaleWhenTouchesAreClose() {
        val p = listOf(touch(300.0, 300.0, 2.0, 10.0, 40.0), touch(330.0, 310.0, 2.0, 10.0, 40.0))
        val (k, ox, oy) = Calib.fit(p, 2.0)
        assertEquals(2.0, k, 1e-9)
        assertEquals(10.0, ox, 1e-6)
        assertEquals(40.0, oy, 1e-6)
    }

    @Test
    fun oneTouchGivesTheOffset() {
        val (k, ox, oy) = Calib.fit(listOf(touch(100.0, 100.0, 1.875, 0.0, 60.0)), 1.875)
        assertEquals(1.875, k, 1e-9)
        assertEquals(0.0, ox, 1e-6)
        assertEquals(60.0, oy, 1e-6)
    }

    @Test
    fun aWronglyPairedTouchStandsOut() {
        val good = listOf(touch(100.0, 100.0, 2.0, 0.0, 50.0), touch(500.0, 700.0, 2.0, 0.0, 50.0), touch(300.0, 400.0, 2.0, 0.0, 50.0))
        val bad = doubleArrayOf(400.0, 200.0, 100.0, 900.0)
        val f = Calib.fit(good + listOf(bad), 2.0)
        val r = (good + listOf(bad)).map { Calib.residual(it, f) }
        assert(r.last() > 25.0)
        val clean = Calib.fit(good, 2.0)
        assertEquals(2.0, clean.first, 1e-6)
    }

    @Test
    fun fitAtKeepsTheScaleAndFindsThePosition() {
        val p = listOf(touch(100.0, 200.0, 2.0, 12.0, 60.0), touch(700.0, 900.0, 2.0, 12.0, 60.0))
        val (k, ox, oy) = Calib.fitAt(p, 2.0)
        assertEquals(2.0, k, 1e-9)
        assertEquals(12.0, ox, 1e-6)
        assertEquals(60.0, oy, 1e-6)
    }
}
